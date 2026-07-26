import json
import logging
import mimetypes
import re
from datetime import date

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.db.models import Avg, Count, Q, Sum
from django.http import (
    FileResponse,
    Http404,
    HttpResponseRedirect,
    StreamingHttpResponse,
)
from django.shortcuts import get_object_or_404
from rest_framework import filters, permissions, status, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.authtoken.views import ObtainAuthToken
from rest_framework.decorators import (
    action,
    api_view,
    permission_classes,
    throttle_classes,
)
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, ScopedRateThrottle
from rest_framework.views import APIView

from . import commerce, payments
from .access import owned_book_ids, user_can_read
from .authentication import token_expired
from .commerce import CheckoutError
from .models import (
    Annotation,
    Author,
    Book,
    Bookmark,
    Collection,
    CollectionItem,
    CollectionPurchase,
    Payment,
    Purchase,
    ReadingProgress,
    Review,
)
from .serializers import (
    AdminUserSerializer,
    AnnotationSerializer,
    AuthorSerializer,
    BookDetailSerializer,
    BookListSerializer,
    BookWriteSerializer,
    BookmarkSerializer,
    CollectionDetailSerializer,
    CollectionListSerializer,
    CollectionWriteSerializer,
    LibraryEntrySerializer,
    PaymentSerializer,
    ReadingProgressSerializer,
    RegisterSerializer,
    ReviewSerializer,
    UserSerializer,
)
from .youtube import download_bytes, fetch_oembed

User = get_user_model()
logger = logging.getLogger("store.payments")

# Upper bounds on batch/admin endpoints so a single request can't tie up a
# worker with unbounded work (see audit M3). Generous enough for real bulk use.
MAX_BULK_BOOKS = 500
MAX_YOUTUBE_IMPORT_URLS = 50


# ---- Helpers --------------------------------------------------------------

# Books are readable via direct purchase, a purchased collection, or a free
# (open) collection — see store/access.py.
user_owns_book = user_can_read


def resolve_media_user(request):
    """Authenticate a media request via the DRF auth header OR a ?token= query
    param. The query param is needed because HTML <audio>/<img> elements and the
    PDF worker can't always send an Authorization header."""
    if request.user and request.user.is_authenticated:
        return request.user
    key = request.GET.get("token")
    if key:
        try:
            token = Token.objects.select_related("user").get(key=key)
        except Token.DoesNotExist:
            return None
        if token_expired(token):
            token.delete()
            return None
        return token.user
    return None


RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)")
CHUNK = 8192


def _harden_media_headers(resp):
    """Reduce leakage of the token-in-URL that authenticates media requests
    (see audit H1/H2): keep responses out of shared caches, strip the referrer
    so the URL isn't forwarded, and forbid MIME sniffing. A full fix (short-TTL
    scoped media URLs) is tracked separately."""
    resp["Cache-Control"] = "private, no-store"
    resp["Referrer-Policy"] = "no-referrer"
    resp["X-Content-Type-Options"] = "nosniff"
    return resp


def stream_protected_file(request, file_field, download_name):
    """Stream a protected file with HTTP Range support (so audio can seek).

    Returns 200 for a full body, or 206 (Partial Content) when the client sends
    a Range header — required for <audio> scrubbing and resuming.
    """
    content_type = mimetypes.guess_type(download_name)[0] or "application/octet-stream"
    size = file_field.size
    range_header = request.headers.get("Range")

    if not range_header:
        resp = FileResponse(
            file_field.open("rb"), content_type=content_type
        )
        resp["Accept-Ranges"] = "bytes"
        resp["Content-Length"] = str(size)
        return _harden_media_headers(resp)

    match = RANGE_RE.match(range_header)
    if not match:
        return _harden_media_headers(
            FileResponse(file_field.open("rb"), content_type=content_type)
        )

    start_s, end_s = match.groups()
    start = int(start_s) if start_s else 0
    end = int(end_s) if end_s else size - 1
    end = min(end, size - 1)
    if start > end:
        resp = Response(status=status.HTTP_416_REQUESTED_RANGE_NOT_SATISFIABLE)
        resp["Content-Range"] = f"bytes */{size}"
        return resp

    length = end - start + 1

    def chunk_generator():
        with file_field.open("rb") as fh:
            fh.seek(start)
            remaining = length
            while remaining > 0:
                data = fh.read(min(CHUNK, remaining))
                if not data:
                    break
                remaining -= len(data)
                yield data

    resp = StreamingHttpResponse(
        chunk_generator(), status=status.HTTP_206_PARTIAL_CONTENT, content_type=content_type
    )
    resp["Content-Range"] = f"bytes {start}-{end}/{size}"
    resp["Accept-Ranges"] = "bytes"
    resp["Content-Length"] = str(length)
    return _harden_media_headers(resp)


# ---- Auth -----------------------------------------------------------------

class AuthRateThrottle(AnonRateThrottle):
    """Tighter, dedicated limit for login/registration (brute-force defence).
    Rate comes from DEFAULT_THROTTLE_RATES['auth'] in settings."""

    scope = "auth"


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([AuthRateThrottle])
def register(request):
    serializer = RegisterSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    user = serializer.save()
    token = Token.objects.get(user=user)
    return Response(
        {"token": token.key, "user": UserSerializer(user).data},
        status=status.HTTP_201_CREATED,
    )


class LoginView(ObtainAuthToken):
    """Username + password -> {token, user}. Built on DRF's ObtainAuthToken."""

    permission_classes = [permissions.AllowAny]
    throttle_classes = [AuthRateThrottle]

    def post(self, request, *args, **kwargs):
        serializer = self.serializer_class(
            data=request.data, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]
        token, created = Token.objects.get_or_create(user=user)
        # Rotate a stale token so re-login always returns a usable one.
        if not created and token_expired(token):
            token.delete()
            token = Token.objects.create(user=user)
        return Response({"token": token.key, "user": UserSerializer(user).data})


@api_view(["GET"])
@permission_classes([permissions.IsAuthenticated])
def me(request):
    return Response(UserSerializer(request.user).data)


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def logout(request):
    # Invalidate the current token so it can't be reused.
    Token.objects.filter(user=request.user).delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


# ---- Catalogue ------------------------------------------------------------

class IsAdminOrReadOnly(permissions.BasePermission):
    """Anyone may read; only staff may create/update/delete catalogue items."""

    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            return True
        return bool(request.user and request.user.is_staff)


class AuthorViewSet(viewsets.ModelViewSet):
    queryset = Author.objects.all().order_by("name")
    serializer_class = AuthorSerializer
    permission_classes = [IsAdminOrReadOnly]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ["name", "bio"]
    ordering_fields = ["name", "id"]
    ordering = ["name"]


class BookViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAdminOrReadOnly]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ["title", "author__name"]
    ordering_fields = ["title", "price", "published", "created_at", "id"]
    ordering = ["title"]

    def get_queryset(self):
        qs = Book.objects.select_related("author").all()
        # Non-staff only ever see published books in the catalogue.
        if not (self.request.user and self.request.user.is_staff):
            qs = qs.filter(is_published=True)
        return qs.order_by("title")

    def get_serializer_class(self):
        if self.action in ("create", "update", "partial_update", "bulk"):
            return BookWriteSerializer
        if self.action == "retrieve":
            return BookDetailSerializer
        return BookListSerializer

    def list(self, request, *args, **kwargs):
        """Catalogue listing with ratings + ownership resolved in bulk.

        Without this, BookListSerializer would run an average-rating aggregate
        AND up to three ownership queries *per book* (~N+1 on the busiest
        endpoint). We precompute both for the whole page in a couple of queries
        and pass them via context — the same technique the collection views use.
        (Audit H3.)
        """
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        objects = list(page) if page is not None else list(queryset)

        book_ids = [book.id for book in objects]
        ctx = self.get_serializer_context()
        ctx["ratings_by_book"] = {
            row["book_id"]: round(row["avg"], 1)
            for row in Review.objects.filter(book_id__in=book_ids)
            .values("book_id")
            .annotate(avg=Avg("rating"))
        }
        ctx["owned_book_ids"] = owned_book_ids(request.user, book_ids)

        serializer = BookListSerializer(objects, many=True, context=ctx)
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)

    # -- Bulk add (admin) --------------------------------------------------

    @action(detail=False, methods=["post"], permission_classes=[permissions.IsAdminUser])
    def bulk(self, request):
        """Create many books at once from a list of metadata rows.

        Body: {"books": [{"title", "author_name"|"author", "price", ...}, ...]}
        Files aren't accepted here — add media afterwards by editing a book.
        Returns the created books plus a per-row error list (partial success).
        """
        items = request.data.get("books") or []
        if len(items) > MAX_BULK_BOOKS:
            return Response(
                {"detail": f"Too many books in one request (max {MAX_BULK_BOOKS})."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        created, errors = [], []
        for index, item in enumerate(items):
            row = dict(item)
            row.setdefault("published", str(date.today()))
            serializer = BookWriteSerializer(
                data=row, context=self.get_serializer_context()
            )
            if serializer.is_valid():
                serializer.save()
                created.append(serializer.data)
            else:
                errors.append({"index": index, "errors": serializer.errors})
        return Response(
            {"created": created, "errors": errors},
            status=status.HTTP_201_CREATED if created else status.HTTP_400_BAD_REQUEST,
        )

    # -- Commerce ----------------------------------------------------------
    # Buying a book is handled by the real payment flow in the Payments section
    # below (POST /api/payments/checkout/ then /api/payments/verify/). The old
    # one-click "simulated purchase" action was removed so the only way to gain
    # ownership is through a verified payment (or its dev-mode equivalent).

    # -- Reading position --------------------------------------------------

    @action(detail=True, methods=["get", "put"], permission_classes=[permissions.IsAuthenticated])
    def progress(self, request, pk=None):
        book = self.get_object()
        if not user_owns_book(request.user, book):
            return Response(
                {"detail": "You do not own this book."},
                status=status.HTTP_403_FORBIDDEN,
            )
        obj, _ = ReadingProgress.objects.get_or_create(user=request.user, book=book)
        if request.method == "PUT":
            serializer = ReadingProgressSerializer(obj, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            serializer.save()
            return Response(serializer.data)
        return Response(ReadingProgressSerializer(obj).data)

    # -- Protected file streaming -----------------------------------------

    @action(detail=True, methods=["get"], permission_classes=[permissions.AllowAny])
    def file(self, request, pk=None):
        return self._stream(request, pk, "pdf")

    @action(detail=True, methods=["get"], permission_classes=[permissions.AllowAny])
    def audio(self, request, pk=None):
        return self._stream(request, pk, "audio")

    @action(detail=True, methods=["get"], permission_classes=[permissions.AllowAny])
    def video(self, request, pk=None):
        return self._stream(request, pk, "video")

    def _stream(self, request, pk, kind):
        # AllowAny on the action so we can resolve a ?token= param ourselves.
        book = get_object_or_404(Book, pk=pk)
        user = resolve_media_user(request)
        if not user_owns_book(user, book):
            return Response(
                {"detail": "You do not own this book."},
                status=status.HTTP_403_FORBIDDEN,
            )
        # Video may be hosted externally — redirect owners to the CDN URL.
        if kind == "video" and book.video_url:
            return HttpResponseRedirect(book.video_url)
        field = {
            "pdf": book.pdf_file,
            "audio": book.audio_file,
            "video": book.video_file,
        }[kind]
        if not field:
            raise Http404(f"No {kind} available for this book.")
        return stream_protected_file(request, field, field.name)


# ---- Library --------------------------------------------------------------

class LibraryView(APIView):
    """Books the current user owns, each paired with their reading progress."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        # book_id -> (book, earliest acquisition date). A book can be acquired
        # directly OR by buying a collection that contains it.
        acquired = {}
        for p in Purchase.objects.filter(user=user).select_related(
            "book", "book__author"
        ):
            acquired[p.book_id] = (p.book, p.purchased_at)

        for cp in CollectionPurchase.objects.filter(user=user).prefetch_related(
            "collection__items__book__author"
        ):
            for item in cp.collection.items.all():
                current = acquired.get(item.book_id)
                if current is None or cp.purchased_at < current[1]:
                    acquired[item.book_id] = (item.book, cp.purchased_at)

        progress_by_book = {
            p.book_id: p for p in ReadingProgress.objects.filter(user=user)
        }
        entries = [
            {
                "book": book,
                "progress": progress_by_book.get(book_id),
                "purchased_at": acquired_at,
            }
            for book_id, (book, acquired_at) in acquired.items()
        ]
        entries.sort(key=lambda e: e["purchased_at"], reverse=True)
        serializer = LibraryEntrySerializer(
            entries, many=True, context={"request": request}
        )
        return Response(serializer.data)


# ---- Reading aids ---------------------------------------------------------

class _OwnedByUserViewSet(viewsets.ModelViewSet):
    """Base for per-user resources (bookmarks, annotations): always scoped to the
    requesting user, optionally filtered by ?book=, and requires book ownership
    to create."""

    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None  # per-book lists are returned as plain arrays

    def get_queryset(self):
        qs = self.queryset.filter(user=self.request.user)
        book_id = self.request.query_params.get("book")
        if book_id:
            qs = qs.filter(book_id=book_id)
        return qs

    def perform_create(self, serializer):
        book = serializer.validated_data["book"]
        if not user_owns_book(self.request.user, book):
            from rest_framework.exceptions import PermissionDenied

            raise PermissionDenied("You do not own this book.")
        serializer.save(user=self.request.user)


class BookmarkViewSet(_OwnedByUserViewSet):
    queryset = Bookmark.objects.all()
    serializer_class = BookmarkSerializer


class AnnotationViewSet(_OwnedByUserViewSet):
    queryset = Annotation.objects.all()
    serializer_class = AnnotationSerializer


class ReviewViewSet(viewsets.ModelViewSet):
    queryset = Review.objects.select_related("user", "book").all()
    serializer_class = ReviewSerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]
    pagination_class = None  # returned as a plain array

    def get_queryset(self):
        qs = super().get_queryset()
        book_id = self.request.query_params.get("book")
        if book_id:
            qs = qs.filter(book_id=book_id)
        return qs

    def perform_create(self, serializer):
        book = serializer.validated_data["book"]
        if not user_owns_book(self.request.user, book):
            from rest_framework.exceptions import PermissionDenied

            raise PermissionDenied("You can only review books you own.")
        serializer.save(user=self.request.user)

    def perform_update(self, serializer):
        # A user may only edit their own review.
        if serializer.instance.user != self.request.user:
            raise PermissionDenied("You can only edit your own review.")
        serializer.save()


# ---- Collections ----------------------------------------------------------

class CollectionViewSet(viewsets.ModelViewSet):
    """Public, openly-browsable collections. Anyone can list/read them; only
    staff can create/edit (IsAdminOrReadOnly). Buying a collection grants every
    book inside it (see store/access.py)."""

    permission_classes = [IsAdminOrReadOnly]
    lookup_field = "slug"
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ["title", "description", "tagline"]
    ordering_fields = ["title", "price", "created_at", "id"]
    ordering = ["-created_at"]

    def get_queryset(self):
        # items__book__author so the detail page's get_books can read author
        # names straight from the prefetch cache (no per-book query).
        qs = Collection.objects.prefetch_related("items__book__author").all()
        # Non-staff never see draft (unpublished) collections.
        if not (self.request.user and self.request.user.is_staff):
            qs = qs.filter(is_published=True)
        return qs

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        # Resolve the user's purchased-collection ids once so the serializer's
        # is_owned doesn't run a query per collection in listings.
        user = getattr(self.request, "user", None)
        if user and user.is_authenticated and not user.is_staff:
            ctx["owned_collection_ids"] = set(
                CollectionPurchase.objects.filter(user=user).values_list(
                    "collection_id", flat=True
                )
            )
        return ctx

    def get_serializer_class(self):
        if self.action in ("create", "update", "partial_update"):
            return CollectionWriteSerializer
        if self.action == "retrieve":
            return CollectionDetailSerializer
        return CollectionListSerializer

    @action(detail=False, methods=["get"], permission_classes=[permissions.AllowAny])
    def featured(self, request):
        """Collections to advertise in the home-screen brochure."""
        qs = Collection.objects.filter(
            is_published=True, is_featured=True
        ).prefetch_related("items__book")
        serializer = CollectionListSerializer(
            qs, many=True, context=self.get_serializer_context()
        )
        return Response(serializer.data)

    @action(detail=False, methods=["get"], permission_classes=[permissions.IsAuthenticated])
    def mine(self, request):
        """Collections the current user has purchased, with a reading roll-up."""
        owned_ids = CollectionPurchase.objects.filter(
            user=request.user
        ).values_list("collection_id", flat=True)
        qs = Collection.objects.filter(id__in=owned_ids).prefetch_related(
            "items__book"
        )
        # One query for the user's progress, shared across all collections.
        progress = dict(
            ReadingProgress.objects.filter(user=request.user).values_list(
                "book_id", "percent"
            )
        )
        ctx = self.get_serializer_context()
        ctx["include_progress"] = True
        ctx["progress_by_book"] = progress
        serializer = CollectionListSerializer(qs, many=True, context=ctx)
        return Response(serializer.data)

    # Buying a whole collection goes through the real payment flow — see the
    # Payments section (POST /api/payments/checkout/ with item_type=collection).
    # Free (``is_open``) collections need no purchase at all.


# ---- Payments (Razorpay) --------------------------------------------------
# End-to-end flow:
#   1. POST /api/payments/checkout/  -> creates a gateway order + Payment row,
#      returns everything the browser needs to open Razorpay Checkout.
#   2. Browser pays; Razorpay returns order_id/payment_id/signature.
#   3. POST /api/payments/verify/    -> verifies the signature and grants access.
#   4. POST /api/payments/webhook/razorpay/ -> server-to-server confirmation
#      (the authoritative settlement signal; also grants access, idempotently).
# See store/payments.py (gateway) and store/commerce.py (ownership rules).


class CheckoutView(APIView):
    """Begin a purchase. Body:

        {"item_type": "book", "book_id": 123}
        {"item_type": "collection", "collection_slug": "1-year-mba"}

    Returns the gateway config for the browser. When real Razorpay keys are set
    the response ``provider`` is ``"razorpay"`` (open Razorpay Checkout with the
    given ``order_id``/``key_id``); otherwise it's ``"dev"`` (the developer flow,
    completed without a real charge — never available once live keys exist).
    """

    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "payments"

    def post(self, request):
        item_type = request.data.get("item_type")
        try:
            if item_type == "book":
                book = get_object_or_404(Book, pk=request.data.get("book_id"))
                payment = commerce.start_book_checkout(request.user, book)
            elif item_type == "collection":
                collection = get_object_or_404(
                    Collection, slug=request.data.get("collection_slug")
                )
                payment = commerce.start_collection_checkout(request.user, collection)
            else:
                return Response(
                    {"detail": "item_type must be 'book' or 'collection'."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        except CheckoutError as exc:
            code = (
                status.HTTP_503_SERVICE_UNAVAILABLE
                if exc.code == "unavailable"
                else status.HTTP_400_BAD_REQUEST
            )
            return Response({"detail": exc.message, "code": exc.code}, status=code)
        except payments.PaymentError as exc:
            logger.error("Checkout failed to create order: %s", exc)
            return Response(
                {"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY
            )

        return Response(self._checkout_payload(request, payment), status=status.HTTP_201_CREATED)

    @staticmethod
    def _checkout_payload(request, payment: Payment) -> dict:
        """Shape the response for the browser. ``amount`` is in the smallest
        unit (paise) because that's what Razorpay Checkout expects;
        ``amount_display`` is the human rupee string for our own UI."""
        common = {
            "payment_id": payment.id,
            "order_id": payment.gateway_order_id,
            "amount": payments.to_paise(payment.amount),
            "amount_display": str(payment.amount),
            "currency": payment.currency,
            "description": payment.description,
        }
        if payment.gateway == Payment.Gateway.RAZORPAY:
            return {
                **common,
                "provider": "razorpay",
                "key_id": payments.key_id(),
                "name": getattr(settings, "PAYMENTS_BUSINESS_NAME", "Bookshop"),
                "prefill": {
                    "name": request.user.get_full_name() or request.user.username,
                    "email": request.user.email or "",
                },
            }
        return {**common, "provider": "dev"}


class VerifyPaymentView(APIView):
    """Confirm a payment and grant access. Body for the live flow:

        {"razorpay_order_id": "...", "razorpay_payment_id": "...",
         "razorpay_signature": "..."}

    For the developer flow (no real gateway):

        {"order_id": "order_dev...", "dev": true}

    A user may only verify their OWN payment. Idempotent: re-verifying an
    already-paid payment simply returns success.
    """

    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "payments"

    def post(self, request):
        data = request.data
        order_id = data.get("razorpay_order_id") or data.get("order_id")
        if not order_id:
            return Response(
                {"detail": "Missing order id."}, status=status.HTTP_400_BAD_REQUEST
            )
        # Scope to the requesting user so one user can't confirm another's order.
        payment = get_object_or_404(
            Payment, gateway_order_id=order_id, user=request.user
        )

        if payment.is_paid:  # idempotent
            return Response({"detail": "Payment already confirmed.",
                             "payment": PaymentSerializer(payment).data})

        if payment.gateway == Payment.Gateway.RAZORPAY:
            payment_id = data.get("razorpay_payment_id", "")
            signature = data.get("razorpay_signature", "")
            if not payments.verify_payment_signature(order_id, payment_id, signature):
                commerce.mark_failed(payment, "Signature verification failed.")
                return Response(
                    {"detail": "Payment verification failed."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            payment = commerce.complete_payment(
                payment, gateway_payment_id=payment_id, signature=signature
            )
        else:  # developer flow
            if not (data.get("dev") and payments.dev_checkout_allowed()):
                return Response(
                    {"detail": "Developer checkout is not allowed."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            payment = commerce.complete_payment(
                payment, gateway_payment_id=f"pay_dev_{payment.id}"
            )

        return Response(
            {"detail": "Payment successful.", "payment": PaymentSerializer(payment).data}
        )


class RazorpayWebhookView(APIView):
    """Razorpay -> server settlement notifications.

    This is the AUTHORITATIVE confirmation: it grants access even if the buyer
    closed the tab before the verify call. It authenticates the request by
    HMAC-verifying the raw body against the webhook secret (NOT by user login),
    so it runs unauthenticated and CSRF-exempt. Configure the endpoint URL and
    secret in the Razorpay dashboard and set ``RAZORPAY_WEBHOOK_SECRET``.
    """

    authentication_classes = []  # no SessionAuth -> DRF applies no CSRF check
    permission_classes = [permissions.AllowAny]
    throttle_classes = []  # Razorpay must never be throttled

    def post(self, request):
        signature = request.headers.get("X-Razorpay-Signature", "")
        if not payments.verify_webhook_signature(request.body, signature):
            logger.warning("Rejected Razorpay webhook with bad/missing signature.")
            return Response(status=status.HTTP_400_BAD_REQUEST)

        try:
            event = json.loads(request.body.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return Response(status=status.HTTP_400_BAD_REQUEST)

        event_type = event.get("event", "")
        order_id, payment_id = self._extract_ids(event)

        if event_type in ("payment.captured", "order.paid") and order_id:
            payment = Payment.objects.filter(gateway_order_id=order_id).first()
            if payment:
                # Defense in depth (audit M4): the amount/currency the gateway
                # reports must match what we recorded when the order was created.
                # Razorpay already enforces the order amount, but a mismatch here
                # means something is wrong — refuse to grant rather than trust it.
                amount_paise, cur = self._extract_amount(event)
                expected = payments.to_paise(payment.amount)
                if amount_paise is not None and amount_paise != expected:
                    logger.error(
                        "Webhook amount mismatch for order %s: got %s, expected %s",
                        order_id, amount_paise, expected,
                    )
                    commerce.mark_failed(payment, "Webhook amount mismatch.")
                elif cur and cur.upper() != payment.currency.upper():
                    logger.error(
                        "Webhook currency mismatch for order %s: got %s, expected %s",
                        order_id, cur, payment.currency,
                    )
                    commerce.mark_failed(payment, "Webhook currency mismatch.")
                else:
                    commerce.complete_payment(payment, gateway_payment_id=payment_id)
            else:
                # Unknown order — ack with 200 so Razorpay stops retrying.
                logger.warning("Webhook for unknown order %s", order_id)

        # Always 200 for a validly-signed event so Razorpay doesn't keep retrying.
        return Response({"status": "ok"})

    @staticmethod
    def _extract_ids(event: dict) -> tuple[str, str]:
        payload = event.get("payload", {})
        pay_entity = payload.get("payment", {}).get("entity", {})
        order_entity = payload.get("order", {}).get("entity", {})
        order_id = pay_entity.get("order_id") or order_entity.get("id") or ""
        payment_id = pay_entity.get("id", "")
        return order_id, payment_id

    @staticmethod
    def _extract_amount(event: dict) -> tuple[int | None, str]:
        """Pull the charged amount (in the smallest unit, e.g. paise) and
        currency out of a webhook event, or (None, "") if not present."""
        payload = event.get("payload", {})
        pay_entity = payload.get("payment", {}).get("entity", {})
        order_entity = payload.get("order", {}).get("entity", {})
        raw = pay_entity.get("amount")
        if raw is None:
            raw = order_entity.get("amount")
        currency = pay_entity.get("currency") or order_entity.get("currency") or ""
        try:
            amount = int(raw) if raw is not None else None
        except (TypeError, ValueError):
            amount = None
        return amount, currency


class PaymentHistoryView(APIView):
    """The current user's order history (most recent first)."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        qs = Payment.objects.filter(user=request.user)
        return Response(PaymentSerializer(qs, many=True).data)


# ---- Admin console --------------------------------------------------------

class AdminUserViewSet(viewsets.ModelViewSet):
    """Staff-only user management: list/search, promote/demote, (de)activate,
    and delete. Several guards prevent an admin from locking themselves out."""

    serializer_class = AdminUserSerializer
    permission_classes = [permissions.IsAdminUser]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ["username", "email"]
    ordering_fields = ["username", "date_joined", "id"]
    ordering = ["-date_joined"]

    def get_queryset(self):
        return User.objects.annotate(purchase_count=Count("purchases"))

    def perform_update(self, serializer):
        target = serializer.instance
        # Don't let admins strip their OWN admin/active status (lock-out guard).
        if target == self.request.user:
            will_be_staff = serializer.validated_data.get("is_staff", target.is_staff)
            will_be_active = serializer.validated_data.get("is_active", target.is_active)
            if not (will_be_staff and will_be_active):
                raise PermissionDenied(
                    "You can't remove your own admin access or deactivate yourself."
                )
        serializer.save()

    def destroy(self, request, *args, **kwargs):
        target = self.get_object()
        if target == request.user:
            return Response(
                {"detail": "You can't delete your own account."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if target.is_superuser:
            return Response(
                {"detail": "Superusers can't be deleted from the admin console."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().destroy(request, *args, **kwargs)


class AdminStatsView(APIView):
    """Dashboard numbers for the admin home page."""

    permission_classes = [permissions.IsAdminUser]

    def get(self, request):
        recent = (
            Purchase.objects.select_related("user", "book")
            .order_by("-purchased_at")[:8]
        )
        # Revenue is the authoritative money record: PAID payments through a
        # real gateway (exclude the no-charge developer checkout). Reading it
        # from Payment (not Purchase.price_paid) keeps dev/free grants out of the
        # figure and reflects refunds once that status is used. (Audit L2.)
        revenue = (
            Payment.objects.filter(status=Payment.Status.PAID)
            .exclude(gateway=Payment.Gateway.DEV)
            .aggregate(s=Sum("amount"))["s"]
            or 0
        )
        return Response(
            {
                "books": Book.objects.count(),
                "published_books": Book.objects.filter(is_published=True).count(),
                "draft_books": Book.objects.filter(is_published=False).count(),
                "collections": Collection.objects.count(),
                "users": User.objects.count(),
                "staff": User.objects.filter(is_staff=True).count(),
                "purchases": Purchase.objects.count()
                + CollectionPurchase.objects.count(),
                "revenue": revenue,
                "with_pdf": Book.objects.exclude(pdf_file="").count(),
                "with_audio": Book.objects.exclude(audio_file="").count(),
                "with_video": Book.objects.exclude(
                    Q(video_file="") & Q(video_url="")
                ).count(),
                "recent_purchases": [
                    {
                        "username": p.user.username,
                        "book_title": p.book.title,
                        "price_paid": str(p.price_paid),
                        "purchased_at": p.purchased_at,
                    }
                    for p in recent
                ],
            }
        )


class YouTubeInfoView(APIView):
    """GET ?url=... -> {title, author_name, thumbnail_url, ...} for one video.
    Used to preview a link before importing it."""

    permission_classes = [permissions.IsAdminUser]

    def get(self, request):
        url = request.query_params.get("url", "")
        try:
            return Response(fetch_oembed(url))
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception:
            return Response(
                {"detail": "Couldn't reach YouTube for that link."},
                status=status.HTTP_502_BAD_GATEWAY,
            )


class YouTubeImportView(APIView):
    """POST {urls: [...], price, is_published} -> create a video book per URL.

    We store the YouTube link on ``video_url`` (the player embeds it) and try to
    grab the thumbnail as the cover. Partial success: returns created + errors.
    """

    permission_classes = [permissions.IsAdminUser]

    def post(self, request):
        urls = request.data.get("urls") or []
        if len(urls) > MAX_YOUTUBE_IMPORT_URLS:
            return Response(
                {"detail": f"Too many URLs in one request (max {MAX_YOUTUBE_IMPORT_URLS})."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        price = request.data.get("price", "0") or "0"
        is_published = bool(request.data.get("is_published", True))
        created, errors = [], []

        for raw in urls:
            url = (raw or "").strip()
            if not url:
                continue
            try:
                info = fetch_oembed(url)
            except ValueError as exc:
                errors.append({"url": url, "error": str(exc)})
                continue
            except Exception:
                errors.append({"url": url, "error": "Couldn't reach YouTube."})
                continue

            author, _ = Author.objects.get_or_create(name=info["author_name"])
            book = Book(
                title=info["title"],
                author=author,
                price=price,
                published=date.today(),
                video_url=info["watch_url"],
                is_published=is_published,
                description=f"Video from {info['author_name']} on YouTube.",
            )
            # Best-effort: use the YouTube thumbnail as the cover image.
            try:
                data = download_bytes(info["thumbnail_url"])
                book.cover_image.save(
                    f"yt_{info['video_id']}.jpg", ContentFile(data), save=False
                )
            except Exception:
                pass
            book.save()
            created.append(
                BookListSerializer(book, context={"request": request}).data
            )

        return Response(
            {"created": created, "errors": errors},
            status=status.HTTP_201_CREATED if created else status.HTTP_400_BAD_REQUEST,
        )
