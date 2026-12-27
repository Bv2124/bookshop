"""Product-feature endpoints: categories, wishlist, free samples, promo codes,
certificates, streaks, analytics events, unsubscribe, Google sign-in and the
sitemap feed. Kept apart from views.py (which is already huge); they reuse its
helpers."""
from __future__ import annotations

import logging
import re
from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import signing
from django.db import transaction
from django.db.models import Count, Q
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from rest_framework import permissions, serializers, status
from rest_framework.authtoken.models import Token
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from . import activity, analytics, emails, google_auth, payments, previews, promos, samples
from .access import user_can_read
from .bookstats import book_extras, ratings_and_counts
from .certificates import award_certificate  # noqa: F401 - re-exported
from .models import (
    Book,
    Category,
    Certificate,
    Collection,
    EmailVerification,
    Payment,
    Publisher,
    WishlistItem,
)
from .access import owned_book_ids
from .serializers import BookListSerializer, UserSerializer
from .throttles import AuthRateThrottle

User = get_user_model()
logger_auth = logging.getLogger("store.auth")

UNSUBSCRIBE_SALT = "vaasi.unsubscribe"


def _view_helpers():
    # Imported lazily: views.py imports this module's neighbours at load time.
    from . import views

    return views


# ---- Categories -----------------------------------------------------------

@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def category_list(request):
    """Every category with its number of published books. Not paginated.

    Sub-categories carry ``parent`` (the parent's slug; null for top-level). A
    top-level category's ``book_count`` includes its sub-categories' books, matching
    what ``?category=<slug>`` returns."""
    rows = list(
        Category.objects.select_related("parent")
        .annotate(book_count=Count("books", filter=Q(books__is_published=True)))
        .order_by("sort_order", "name")
    )
    child_totals: dict[int, int] = {}
    for c in rows:
        if c.parent_id:
            child_totals[c.parent_id] = child_totals.get(c.parent_id, 0) + c.book_count
    return Response(
        [
            {
                "id": c.id,
                "name": c.name,
                "slug": c.slug,
                "parent": c.parent.slug if c.parent_id else None,
                "book_count": c.book_count + child_totals.get(c.id, 0),
            }
            for c in rows
        ]
    )


# ---- Wishlist -------------------------------------------------------------

class WishlistView(APIView):
    """GET (paginated, newest saved first) / POST {book: id} (idempotent)."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        views = _view_helpers()
        items = (
            WishlistItem.objects.filter(user=request.user, book__is_published=True)
            .select_related("book__author", "book__publisher")
            .order_by("-created_at", "-id")
        )
        paginator = views.StandardPagination()
        page = paginator.paginate_queryset(items, request, view=self)
        books = [item.book for item in page]
        ids = [b.id for b in books]
        ratings, review_counts = ratings_and_counts(ids)
        ctx = {
            "request": request,
            "ratings_by_book": ratings,
            "owned_book_ids": owned_book_ids(request.user, ids),
            **book_extras(request.user, ids, review_counts=review_counts),
        }
        response = paginator.get_paginated_response(
            BookListSerializer(books, many=True, context=ctx).data
        )
        response["Cache-Control"] = "private, no-cache"
        return response

    def post(self, request):
        raw = request.data.get("book") if hasattr(request.data, "get") else None
        try:
            book_id = int(raw)
        except (TypeError, ValueError):
            raise serializers.ValidationError({"book": "Send the id of the book to save."})
        book = Book.objects.select_related("publisher").filter(pk=book_id).first()
        if book is None or not book.is_published:
            raise serializers.ValidationError({"book": "That book isn't available."})
        # Staff can read everything, which must not stop them saving a book.
        if not request.user.is_staff and user_can_read(request.user, book):
            raise serializers.ValidationError(
                {"book": "You already have this book, so there's nothing to save."}
            )
        item, created = WishlistItem.objects.get_or_create(user=request.user, book=book)
        return Response(
            {"book": book.id, "in_wishlist": True, "created_at": item.created_at},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class WishlistItemView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, book_id):
        WishlistItem.objects.filter(user=request.user, book_id=book_id).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


# ---- Free sample ----------------------------------------------------------

class BookSampleView(APIView):
    """GET /api/books/{id}/sample/ - the first few pages as a PDF, for anyone."""

    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "sample"

    def get(self, request, pk):
        book = get_object_or_404(Book.objects.all(), pk=pk, is_published=True)
        data = samples.build_sample(book)
        if data is None:
            raise NotFound("This book has no free sample.")
        resp = HttpResponse(data, content_type="application/pdf")
        resp["Content-Disposition"] = f'inline; filename="sample-{book.pk}.pdf"'
        resp["X-Content-Type-Options"] = "nosniff"
        resp["Cache-Control"] = "public, max-age=3600"
        return resp


# ---- Free audio / video preview -------------------------------------------

_PREVIEW_RANGE = re.compile(r"^bytes=(\d*)-(\d*)$")


def _bytes_response(request, data: bytes, content_type: str) -> HttpResponse:
    """Serve in-memory ``data`` with single-range support. Safari refuses to play
    media from a server that can't answer ``Range: bytes=0-1`` with a 206."""
    size = len(data)
    match = _PREVIEW_RANGE.match(request.headers.get("Range", "").strip())
    start, end = 0, size - 1
    partial = False
    if match and (match.group(1) or match.group(2)):
        first, last = match.groups()
        if first:
            start = int(first)
            end = min(int(last), size - 1) if last else size - 1
        else:
            start = max(0, size - int(last))
        if start >= size or start > end:
            resp = HttpResponse(status=status.HTTP_416_REQUESTED_RANGE_NOT_SATISFIABLE)
            resp["Content-Range"] = f"bytes */{size}"
            return resp
        partial = True
    body = data[start : end + 1]
    resp = HttpResponse(
        body,
        content_type=content_type,
        status=status.HTTP_206_PARTIAL_CONTENT if partial else status.HTTP_200_OK,
    )
    if partial:
        resp["Content-Range"] = f"bytes {start}-{end}/{size}"
    resp["Accept-Ranges"] = "bytes"
    resp["Content-Length"] = str(len(body))
    resp["X-Content-Type-Options"] = "nosniff"
    resp["Cache-Control"] = "public, max-age=3600"
    return resp


class BookPreviewView(APIView):
    """GET /api/books/{id}/preview/{audio|video}/ - a ~30-second clip, for anyone.

    Only a prefix of the file is ever sent (see previews.py)."""

    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "preview"

    def get(self, request, pk, kind):
        if kind not in previews.KINDS:
            raise NotFound("No such preview.")
        book = get_object_or_404(Book.objects.all(), pk=pk, is_published=True)
        built = previews.build_preview(book, kind)
        if built is None:
            raise NotFound(f"This book has no free {kind} preview.")
        data, content_type = built
        return _bytes_response(request, data, content_type)


# ---- Promo codes ----------------------------------------------------------

class PromoValidateSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=40)
    type = serializers.ChoiceField(choices=["book", "collection"])
    # A book id, or a collection id OR slug.
    id = serializers.CharField(max_length=220)


class PromoValidateView(APIView):
    """POST {code, type: "book"|"collection", id} -> what the code would take off.

    Nothing is reserved or recorded here; checkout re-checks and recomputes."""

    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "promo"

    def post(self, request):
        body = PromoValidateSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        data = body.validated_data
        ref = data["id"].strip()
        if data["type"] == "book":
            if not ref.isdigit():
                raise NotFound("No such book.")
            qs = Book.objects.all()
            if not request.user.is_staff:
                qs = qs.filter(is_published=True)
            target = get_object_or_404(qs, pk=int(ref))
            kind, price = Payment.Kind.BOOK, Decimal(target.price)
        else:
            qs = Collection.objects.all()
            if not request.user.is_staff:
                qs = qs.filter(is_published=True)
            target = get_object_or_404(qs, **({"pk": int(ref)} if ref.isdigit() else {"slug": ref}))
            # Quote against what checkout will charge this user (prorated when
            # they already own some of the books — store/pricing.py).
            from .pricing import collection_quote

            kind, price = Payment.Kind.COLLECTION, collection_quote(request.user, target).price
        try:
            q = promos.quote(request.user, data["code"], kind=kind, target=target, original=price)
        except promos.PromoError as exc:
            return Response(
                {"valid": False, "code": exc.code, "detail": exc.message},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(
            {
                "valid": True,
                "code": q.promo.code,
                "description": q.promo.description,
                "discount": str(q.discount),
                "original": str(q.original),
                "final": str(q.final),
                "currency": payments.currency(),
            }
        )


# ---- Certificates ---------------------------------------------------------

def _holder_name(user, *, public: bool) -> str:
    first, last = (user.first_name or "").strip(), (user.last_name or "").strip()
    if public:
        if first:
            return f"{first} {last[0]}." if last else first
        return user.username
    return user.get_full_name().strip() or user.username


def certificate_payload(cert: Certificate, *, public: bool) -> dict:
    return {
        "code": cert.code,
        "holder_name": _holder_name(cert.user, public=public),
        "book_title": cert.book.title,
        "author": cert.book.author.name,
        "score": cert.score,
        "issued_at": cert.created_at,
        "verify_url_path": f"/certificates/{cert.code}",
    }


class BookCertificateView(APIView):
    """GET /api/books/{id}/certificate/ - the signed-in user's own certificate."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        cert = (
            Certificate.objects.select_related("book__author", "user")
            .filter(user=request.user, book_id=pk)
            .first()
        )
        if cert is None:
            raise NotFound("You haven't earned a certificate for this book yet.")
        return Response(certificate_payload(cert, public=False))


class MyCertificatesView(APIView):
    """GET /api/me/certificates/ - every certificate the signed-in user holds,
    newest first, so they can be found again after the quiz screen."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        certs = (
            Certificate.objects.select_related("book__author", "user")
            .filter(user=request.user)
            .order_by("-created_at")
        )
        return Response(
            [
                {**certificate_payload(c, public=False), "book_id": c.book_id}
                for c in certs
            ]
        )


class PublicCertificateView(APIView):
    """GET /api/certificates/{code}/ - verification, with the holder's name reduced
    to first name + last initial."""

    permission_classes = [permissions.AllowAny]

    def get(self, request, code):
        cert = (
            Certificate.objects.select_related("book__author", "user").filter(code=code).first()
        )
        if cert is None:
            raise NotFound("No certificate with that code.")
        return Response(certificate_payload(cert, public=True))


# ---- Streak ---------------------------------------------------------------

@api_view(["GET"])
@permission_classes([permissions.IsAuthenticated])
def my_streak(request):
    from .models import profile_for

    stats = activity.streak_stats(request.user)
    stats["daily_goal_minutes"] = profile_for(request.user).daily_goal_minutes
    return Response(stats)


# ---- Analytics events -----------------------------------------------------

class EventView(APIView):
    """POST /api/events/ -> always 204. Bad bodies, bad props and unknown event
    names are quietly dropped: analytics must never break the page that sent it."""

    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "events"

    def post(self, request):
        try:
            data = request.data
            if not hasattr(data, "get"):
                data = {}
            analytics.record(
                name=data.get("name"),
                user=request.user,
                session=data.get("session"),
                props=data.get("props"),
                path=data.get("path"),
            )
        except Exception:  # noqa: BLE001 - analytics must never error
            logging.getLogger("store").warning("Dropped an analytics event", exc_info=True)
        return Response(status=status.HTTP_204_NO_CONTENT)


class FunnelView(APIView):
    """GET /api/admin/analytics/funnel/?days=30 (staff only)."""

    permission_classes = [permissions.IsAdminUser]

    def get(self, request):
        try:
            days = int(request.query_params.get("days") or 30)
        except ValueError:
            raise serializers.ValidationError({"days": "Must be a whole number."})
        days = max(1, min(days, 365))
        return Response(analytics.funnel_report(days))


# ---- Unsubscribe ----------------------------------------------------------

def unsubscribe_token(user) -> str:
    return signing.dumps({"u": user.pk}, salt=UNSUBSCRIBE_SALT)


def unsubscribe(request):
    """GET /api/unsubscribe/?token= - one click, no login. The token is signed with
    the secret key and carries only the user id; it does not expire (an old email
    must still be able to unsubscribe)."""
    from .models import profile_for

    accepts_html = "text/html" in request.headers.get("Accept", "")
    try:
        payload = signing.loads(request.GET.get("token", ""), salt=UNSUBSCRIBE_SALT)
        user = User.objects.get(pk=payload["u"])
    except (signing.BadSignature, User.DoesNotExist, KeyError, TypeError):
        body = {"unsubscribed": False, "detail": "This unsubscribe link isn't valid."}
        if accepts_html:
            return HttpResponse(
                _unsubscribe_page("Link not valid", body["detail"]), status=400
            )
        return JsonResponse(body, status=400)
    profile = profile_for(user)
    if profile.marketing_opt_in:
        profile.marketing_opt_in = False
        profile.save(update_fields=["marketing_opt_in"])
    detail = "You've been unsubscribed from Vaasi reminder and new-release emails."
    if accepts_html:
        return HttpResponse(_unsubscribe_page("You're unsubscribed", detail))
    return JsonResponse({"unsubscribed": True, "detail": detail})


def _unsubscribe_page(title: str, message: str) -> str:
    from django.utils.html import escape

    return (
        "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>"
        f"<title>{escape(title)}</title>"
        "<body style='font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem'>"
        f"<h1>{escape(title)}</h1><p>{escape(message)}</p>"
        "<p style='color:#666'>Receipts and sign-in codes are still sent. "
        "You can switch reminders back on in your account.</p></body>"
    )


# ---- Google sign-in -------------------------------------------------------

@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def auth_config(request):
    """Public sign-in options the frontend needs before showing the login screen."""
    return Response({"google_client_id": settings.GOOGLE_CLIENT_ID or None})


_USERNAME_JUNK = re.compile(r"[^a-z0-9_.-]+")


def _unique_username(email: str) -> str:
    base = _USERNAME_JUNK.sub("", email.split("@")[0].lower())[:30] or "reader"
    if len(base) < 3:
        base = f"{base}reader"
    candidate, n = base, 1
    while User.objects.filter(username__iexact=candidate).exists():
        n += 1
        candidate = f"{base}{n}"[:150]
    return candidate


def _user_for_google(claims: dict):
    """The account for a verified Google identity: linked by email, or created."""
    email = claims["email"].strip().lower()
    user = (
        User.objects.filter(email__iexact=email).order_by("-is_active", "id").first()
    )
    if user is not None:
        if not user.is_active:
            return None
        if emails.requires_verification(user):
            # Someone may have signed up with this address without ever proving
            # they own it. Google just proved the real owner does, so lock that
            # earlier claimant out: their password and sessions stop working.
            user.set_unusable_password()
            user.save(update_fields=["password"])
            Token.objects.filter(user=user).delete()
        EmailVerification.objects.update_or_create(user=user, defaults={"email": user.email})
        return user
    with transaction.atomic():
        user = User(username=_unique_username(email), email=email)
        user.first_name = (claims.get("given_name") or "")[:150]
        user.last_name = (claims.get("family_name") or "")[:150]
        user.set_unusable_password()
        user.save()
        EmailVerification.objects.create(user=user, email=email)
    return user


class GoogleLoginView(APIView):
    """POST {credential} -> {token, user}, exactly like a password login."""

    permission_classes = [permissions.AllowAny]
    throttle_classes = [AuthRateThrottle]

    def post(self, request):
        if not google_auth.enabled():
            raise NotFound("Google sign-in isn't enabled.")
        credential = request.data.get("credential") if hasattr(request.data, "get") else None
        claims = google_auth.verify_credential(credential)
        if claims is None:
            return Response(
                {"detail": "Google sign-in failed. Please try again."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user = _user_for_google(claims)
        if user is None:
            return Response(
                {"detail": "This account is disabled."}, status=status.HTTP_403_FORBIDDEN
            )
        logger_auth.info("Google sign-in for user=%s.", user.pk)
        token = _view_helpers().issue_token(user)
        user = User.objects.select_related("profile", "email_verification").get(pk=user.pk)
        return Response({"token": token.key, "user": UserSerializer(user).data})


# ---- Sitemap feed ---------------------------------------------------------

SITEMAP_MAX_BOOKS = 5000


class SitemapDataView(APIView):
    """GET /api/sitemap-data/ - what a server-rendered sitemap needs, nothing more."""

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        books = list(
            Book.objects.filter(is_published=True)
            .order_by("-updated_at", "-id")
            .values("id", "updated_at")[:SITEMAP_MAX_BOOKS]
        )
        collections = list(
            Collection.objects.filter(is_published=True)
            .order_by("-created_at")
            .values("slug", "created_at")
        )
        publishers = list(
            Publisher.objects.filter(
                status=Publisher.Status.APPROVED, books__is_published=True
            )
            .distinct()
            .order_by("slug")
            .values("slug")
        )
        resp = Response(
            {
                "books": books,
                "collections": [
                    {"slug": c["slug"], "updated_at": c["created_at"]} for c in collections
                ],
                "publishers": publishers,
            }
        )
        resp["Cache-Control"] = "public, max-age=300, stale-while-revalidate=600"
        return resp
