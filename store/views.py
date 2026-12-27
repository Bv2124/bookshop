import json
import logging
import mimetypes
import os
import re
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from datetime import timezone as dt_timezone

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from django.db.models import (
    Avg,
    F,
    Case,
    Count,
    DateTimeField,
    OuterRef,
    Prefetch,
    ProtectedError,
    Q,
    Subquery,
    Sum,
    Value,
    When,
)
from django.db.models.functions import Coalesce, Lower
from django.utils import timezone
from django.http import (
    FileResponse,
    Http404,
    HttpResponseRedirect,
    StreamingHttpResponse,
)
from django.shortcuts import get_object_or_404
from django.utils.cache import get_conditional_response
from django.utils.http import http_date
from django.utils import timezone
from rest_framework import filters, permissions, serializers, status, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.authtoken.views import ObtainAuthToken
from rest_framework.decorators import (
    action,
    api_view,
    permission_classes,
    throttle_classes,
)
from rest_framework.exceptions import PermissionDenied
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle, UserRateThrottle
from rest_framework.views import APIView

from . import activity, commerce, emails, lockout, payments, quizzes
from .publishing import money as publishing_money
from .access import owned_book_ids, user_can_read
from .bookstats import book_extras, ratings_and_counts
from .commerce import CheckoutError
from .signing import make_media_ticket, read_media_ticket, ttl_seconds
from .models import (
    Annotation,
    Author,
    Book,
    Bookmark,
    Collection,
    CollectionItem,
    CollectionPurchase,
    EmailOTP,
    EarningEntry,
    EmailVerification,
    Payment,
    Publisher,
    Purchase,
    ReadingProgress,
    Review,
    profile_for,
)
from .authentication import token_expired
from .serializers import (
    MAX_YOUTUBE_IMPORT_URLS,
    AccountUpdateSerializer,
    AdminUserSerializer,
    AnnotationSerializer,
    AuthorSerializer,
    BookDetailSerializer,
    BookListSerializer,
    BookWriteSerializer,
    BookmarkSerializer,
    CheckoutRequestSerializer,
    CollectionDetailSerializer,
    CollectionListSerializer,
    CollectionWriteSerializer,
    ConfirmSignupSerializer,
    LibraryEntrySerializer,
    PasswordChangeSerializer,
    PasswordResetConfirmSerializer,
    PaymentSerializer,
    ReadingProgressSerializer,
    RegisterSerializer,
    RequestEmailCodeSerializer,
    ResendSignupCodeSerializer,
    ReviewSerializer,
    UserSerializer,
    YouTubeImportRequestSerializer,
    VerifyEmailSerializer,
)
# Re-exported: `from store.views import AuthRateThrottle` predates throttles.py.
from .throttles import (
    AuthRateThrottle,
    LoginUsernameThrottle,
    MediaStreamThrottle,
    MediaTicketThrottle,
    SensitiveAuthThrottle,
)
from .youtube import download_bytes, fetch_oembed

# Browsers only load subtitles served as text/vtt; Windows' registry often lacks it.
mimetypes.add_type("text/vtt", ".vtt")

User = get_user_model()
logger = logging.getLogger("store.payments")
# Auth events (failed logins, lockouts, OTP issue/verify) so ops can spot an
# attack in progress. Never log codes, tokens, or passwords.
logger_auth = logging.getLogger("store.auth")
# One INFO line per media ticket issued, so downloads/opens are countable.
logger_media = logging.getLogger("store.media")

# Upper bounds on batch/admin endpoints so a single request can't tie up a
# worker with unbounded work (see audit M3). Generous enough for real bulk use.
# (MAX_YOUTUBE_IMPORT_URLS lives with its request serializer.)
MAX_BULK_BOOKS = 500


# ---- Helpers --------------------------------------------------------------

# Books are readable via direct purchase, a purchased collection, or a free
# (open) collection — see store/access.py.
user_owns_book = user_can_read


def int_param(request, name):
    """An integer query param: None when missing/blank, else int. Garbage is a
    400 rather than a ValueError 500 deep inside the ORM (ROB-2)."""
    raw = request.query_params.get(name)
    if raw is None or not raw.strip():
        return None
    try:
        return int(raw)
    except ValueError:
        raise serializers.ValidationError({name: "Must be an integer."})


def ratings_for(book_ids) -> dict:
    """{book_id: average rating rounded to 1dp} for many books in ONE query."""
    return {
        row["book_id"]: round(row["avg"], 1)
        for row in Review.objects.filter(book_id__in=book_ids)
        .values("book_id")
        .annotate(avg=Avg("rating"))
    }


class StandardPagination(PageNumberPagination):
    """20 per page by default; clients on fast links may ask for up to 50."""

    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 50


class ReviewPagination(StandardPagination):
    page_size = 10  # reviews are long-ish text; keep the first paint small


class _ProtectedDestroyMixin:
    """destroy() that turns a PROTECT-ed delete into HTTP 409 with a hint at
    the safe alternative, instead of a 500 (DATA-4/5/6)."""

    def protected_delete_message(self, instance) -> str:
        raise NotImplementedError

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            self.perform_destroy(instance)
        except ProtectedError:
            return Response(
                {"detail": self.protected_delete_message(instance)},
                status=status.HTTP_409_CONFLICT,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


def resolve_media_user(request):
    """Authenticate a media request via the DRF auth header OR a short-lived
    ``?ticket=`` query param.

    The query param exists because HTML <audio>/<video> elements and the PDF
    worker can't attach an Authorization header. It carries a *scoped, minutes-
    long ticket* (see store/signing.py) rather than the account token — a ticket
    that leaks into a log or browser history grants one book for a few minutes,
    not the whole account for a month (audit H3).

    ``?token=`` (the raw account token) is no longer accepted.
    """
    if request.user and request.user.is_authenticated:
        return request.user

    raw = request.GET.get("ticket")
    if not raw:
        return None
    claim = read_media_ticket(raw)
    if not claim:
        return None
    # A ticket is bound to one book + medium; refuse to let it unlock another.
    view_book_id = getattr(request, "_media_book_id", None)
    view_kind = getattr(request, "_media_kind", None)
    if view_book_id is not None and claim["book_id"] != view_book_id:
        return None
    if view_kind is not None and claim["kind"] != view_kind:
        return None

    try:
        user = User.objects.get(pk=claim["user_id"])
    except User.DoesNotExist:
        return None
    # Mirror DRF's TokenAuthentication: a deactivated account authenticates
    # nowhere, including here (audit H2).
    if not user.is_active:
        return None
    return user


RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)")
CHUNK = 64 * 1024


def _harden_media_headers(resp):
    """Reduce leakage of the token-in-URL that authenticates media requests
    (see audit H1/H2): keep responses out of shared caches, strip the referrer
    so the URL isn't forwarded, and forbid MIME sniffing. A full fix (short-TTL
    scoped media URLs) is tracked separately."""
    resp["Cache-Control"] = "private, no-store"
    resp["Referrer-Policy"] = "no-referrer"
    resp["X-Content-Type-Options"] = "nosniff"
    return resp


def _is_local_storage(storage) -> bool:
    return isinstance(storage, FileSystemStorage)


def _file_validators(file_field, size):
    """(weak ETag, last-modified epoch|None) from size + mtime - no hashing.

    Lets the offline client revalidate a downloaded file with a cheap 304 instead
    of fetching it again. Falls back to a size-only tag if the storage can't say
    when the file changed."""
    try:
        mtime = int(file_field.storage.get_modified_time(file_field.name).timestamp())
    except (NotImplementedError, OSError, ValueError, AttributeError):
        mtime = None
    return f'W/"{size:x}-{mtime or 0:x}"', mtime


def _with_validators(resp, etag, mtime):
    resp["ETag"] = etag
    if mtime is not None:
        resp["Last-Modified"] = http_date(mtime)
    return resp


def stream_protected_file(request, file_field, download_name):
    """Stream a protected file with HTTP Range support (so audio can seek).

    Returns 200 for a full body, or 206 (Partial Content) when the client sends
    a Range header — required for <audio> scrubbing and resuming. Callers have
    ALREADY done the ownership checks.

    With object storage the bytes aren't ours to stream: the owner is sent a 302
    to a short-lived presigned URL and S3/R2 serves the file (Range included).
    """
    if not _is_local_storage(file_field.storage):
        url = file_field.storage.url(
            file_field.name,
            expire=getattr(settings, "PROTECTED_PRESIGN_SECONDS", 300),
        )
        return _harden_media_headers(HttpResponseRedirect(url))

    content_type = mimetypes.guess_type(download_name)[0] or "application/octet-stream"
    size = file_field.size
    etag, mtime = _file_validators(file_field, size)
    range_header = request.headers.get("Range")

    if not range_header:
        # Offline clients revalidate downloaded files: 304 with no body.
        not_modified = get_conditional_response(
            request, etag=etag, last_modified=mtime
        )
        if not_modified is not None:
            return _harden_media_headers(_with_validators(not_modified, etag, mtime))
        resp = FileResponse(
            file_field.open("rb"), content_type=content_type
        )
        resp["Accept-Ranges"] = "bytes"
        resp["Content-Length"] = str(size)
        return _harden_media_headers(_with_validators(resp, etag, mtime))

    match = RANGE_RE.match(range_header)
    if not match:
        return _harden_media_headers(
            _with_validators(
                FileResponse(file_field.open("rb"), content_type=content_type), etag, mtime
            )
        )

    start_s, end_s = match.groups()
    if not start_s and not end_s:
        # "bytes=-" is malformed; serve the whole body.
        return _harden_media_headers(
            _with_validators(
                FileResponse(file_field.open("rb"), content_type=content_type), etag, mtime
            )
        )
    if start_s:
        start = int(start_s)
        end = min(int(end_s), size - 1) if end_s else size - 1
    else:
        # Suffix range: "bytes=-500" means the LAST 500 bytes, not 0-500
        # (audit L3 — this used to be parsed as bytes=0-500).
        suffix = int(end_s)
        if suffix == 0:
            resp = Response(status=status.HTTP_416_REQUESTED_RANGE_NOT_SATISFIABLE)
            resp["Content-Range"] = f"bytes */{size}"
            return resp
        start = max(0, size - suffix)
        end = size - 1
    if start >= size or start > end:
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
    return _harden_media_headers(_with_validators(resp, etag, mtime))


# ---- Auth -----------------------------------------------------------------

def issue_token(user) -> Token:
    """The user's auth token, with a fresh expiry window.

    One token per user (DRF's model), but signing in again must not sign the
    user out everywhere else: an unexpired token is kept and its clock
    restarted; an expired one is replaced. Logout and password changes still
    delete it, which is what actually ends a stolen session.
    """
    token, created = Token.objects.get_or_create(user=user)
    if created:
        return token
    if token_expired(token):
        token.delete()
        return Token.objects.create(user=user)
    Token.objects.filter(pk=token.pk).update(created=timezone.now())
    token.refresh_from_db()
    return token


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([AuthRateThrottle])
def register(request):
    """Create the account and email a code. **No token is issued**: the address
    must be confirmed first (``confirm_signup``), which is what signs them in."""
    serializer = RegisterSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    user = serializer.save()
    emails.send_signup_code(user)
    return Response(
        {
            "verification_required": True,
            "username": user.username,
            "email": user.email,
        },
        status=status.HTTP_201_CREATED,
    )


_BAD_SIGNUP_CODE = "That code is invalid or has expired. Request a new one."


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([AuthRateThrottle, LoginUsernameThrottle, SensitiveAuthThrottle])
def confirm_signup(request):
    """Second step of signup: username + emailed code -> {token, user}."""
    serializer = ConfirmSignupSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data

    user = User.objects.filter(username__iexact=data["username"], is_active=True).first()
    if user is None:
        return Response({"detail": _BAD_SIGNUP_CODE}, status=status.HTTP_400_BAD_REQUEST)
    if emails.is_verified(user):
        return Response(
            {"detail": "That email is already verified. Please log in."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    ok, reason = emails.verify(user, EmailOTP.Purpose.SIGNUP, data["code"])
    if not ok:
        return Response({"detail": reason}, status=status.HTTP_400_BAD_REQUEST)

    EmailVerification.objects.update_or_create(
        user=user, defaults={"email": user.email}
    )
    logger_auth.info("Signup email confirmed for user=%s.", user.pk)
    return Response({"token": issue_token(user).key, "user": UserSerializer(user).data})


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([AuthRateThrottle, LoginUsernameThrottle])
def resend_signup_code(request):
    """Mail a new signup code to an account still awaiting verification.

    Always answers the same way, so it can't be used to find out which usernames
    exist or which are unverified."""
    serializer = ResendSignupCodeSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    user = User.objects.filter(
        username__iexact=serializer.validated_data["username"], is_active=True
    ).first()
    if (
        user is not None
        and emails.requires_verification(user)
        and not emails.throttled(user, EmailOTP.Purpose.SIGNUP)
    ):
        emails.send_signup_code(user)
    return Response(
        {"detail": "If that account is waiting to be verified, a new code is on its way."}
    )


def resolve_login_username(identifier: str) -> str:
    """Map what the user typed in the login box to the stored username.

    Exact username first, then a case-insensitive username (usernames are
    unique ignoring case, see RegisterSerializer), then an email address
    (also unique ignoring case). Anything unknown is returned as typed, so the
    normal "wrong credentials" path answers it — nothing here reveals whether an
    account exists."""
    value = (identifier or "").strip()
    if not value:
        return value
    if User.objects.filter(username=value).exists():
        return value
    match = User.objects.filter(username__iexact=value).values_list("username", flat=True)[:2]
    if len(match) == 1:
        return match[0]
    if "@" in value:
        match = User.objects.filter(email__iexact=value).values_list("username", flat=True)[:2]
        if len(match) == 1:
            return match[0]
    return value


class LoginView(ObtainAuthToken):
    """Username + password -> {token, user}. Built on DRF's ObtainAuthToken.

    Two layers of brute-force defence: the per-IP ``AuthRateThrottle`` above,
    and a per-account failure counter (store/lockout.py) that the IP throttle
    can't provide — see audit M4.
    """

    permission_classes = [permissions.AllowAny]
    # Per-IP AND per-username buckets: rotating (or spoofing) IPs doesn't buy
    # more guesses at one account (SEC-4).
    throttle_classes = [AuthRateThrottle, LoginUsernameThrottle]

    def post(self, request, *args, **kwargs):
        # Accept the email address or the username in any letter case (Postel):
        # phone keyboards type "Alice" for "alice". Resolved to the stored
        # username before the lockout check, so every spelling shares one bucket.
        username = resolve_login_username(str(request.data.get("username") or ""))
        if lockout.is_locked(username):
            logger_auth.warning("Login blocked: account %r is locked out.", username)
            return Response(
                {
                    "detail": (
                        "Too many failed sign-in attempts for this account. "
                        "Please try again later."
                    )
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
                headers={"Retry-After": str(lockout.retry_after())},
            )

        serializer = self.serializer_class(
            data={
                "username": username,
                **({"password": request.data["password"]} if "password" in request.data else {}),
            },
            context={"request": request},
        )
        try:
            serializer.is_valid(raise_exception=True)
        except Exception:
            # Wrong password, unknown user, or inactive account all land here.
            # Count it against the account before re-raising DRF's generic error
            # (which deliberately doesn't say which of the three it was).
            count = lockout.record_failure(username)
            logger_auth.info(
                "Failed login for %r (%s/%s before lockout).",
                username, count, getattr(settings, "LOGIN_MAX_FAILURES", 10),
            )
            raise

        user = serializer.validated_data["user"]
        lockout.clear(username)
        # Correct password, but the address was never confirmed: no token yet.
        # Mail a fresh code (unless one just went out) and tell the client to
        # show the verify screen.
        if emails.requires_verification(user):
            if not emails.throttled(user, EmailOTP.Purpose.SIGNUP):
                emails.send_signup_code(user)
            return Response(
                {
                    "detail": "Please verify your email address — we've sent you a code.",
                    "code": "email_not_verified",
                    "username": user.username,
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        # A fresh expiry window on every login, so an active user isn't logged
        # out N days after their FIRST login (UX-4) — without signing out their
        # other devices (see issue_token).
        token = issue_token(user)
        return Response({"token": token.key, "user": UserSerializer(user).data})


@api_view(["GET", "PATCH"])
@permission_classes([permissions.IsAuthenticated])
def me(request):
    if request.method == "PATCH":
        body = AccountUpdateSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        changes = {
            k: body.validated_data[k]
            for k in ("marketing_opt_in", "daily_goal_minutes")
            if k in body.validated_data
        }
        # The name printed on certificates lives on the User row itself.
        names = {
            k: body.validated_data[k].strip()
            for k in ("first_name", "last_name")
            if k in body.validated_data
        }
        if names:
            for k, v in names.items():
                setattr(request.user, k, v)
            request.user.save(update_fields=list(names))
        if changes:
            profile = profile_for(request.user)
            for k, v in changes.items():
                setattr(profile, k, v)
            profile.save(update_fields=list(changes))
        request.user = User.objects.select_related("profile").get(pk=request.user.pk)
    return Response(UserSerializer(request.user).data)


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def logout(request):
    # Invalidate the current token so it can't be reused.
    Token.objects.filter(user=request.user).delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


# ---- Email verification ---------------------------------------------------

@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
@throttle_classes([AuthRateThrottle])
def send_email_code(request):
    """Email the signed-in user a fresh verification code for their address."""
    user = request.user
    if not user.email:
        return Response(
            {"detail": "Add an email address to your account first."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    record = getattr(user, "email_verification", None)
    if record and record.is_current_for(user):
        return Response({"detail": "That address is already verified."})
    if emails.throttled(user, EmailOTP.Purpose.SIGNUP):
        return Response(
            {"detail": "A code was just sent. Please wait a moment before asking again."},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )
    emails.send_signup_code(user)
    return Response({"detail": "Verification code sent."})


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
@throttle_classes([AuthRateThrottle, SensitiveAuthThrottle])
def verify_email(request):
    """Confirm the signed-in user's address with the emailed code."""
    serializer = VerifyEmailSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    user = request.user
    ok, reason = emails.verify(
        user, EmailOTP.Purpose.SIGNUP, serializer.validated_data["code"]
    )
    if not ok:
        return Response({"detail": reason}, status=status.HTTP_400_BAD_REQUEST)
    EmailVerification.objects.update_or_create(
        user=user, defaults={"email": user.email}
    )
    logger_auth.info("Email verified for user=%s.", user.pk)
    return Response({"detail": "Email verified.", "user": UserSerializer(user).data})


# ---- Password reset (forgotten password) -----------------------------------

@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([AuthRateThrottle])
def request_password_reset(request):
    """Start a reset. Always responds identically whether or not the address is
    registered — otherwise this endpoint becomes an account-enumeration oracle.
    """
    serializer = RequestEmailCodeSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    email = serializer.validated_data.get("email") or ""
    generic = Response(
        {"detail": "If that address has an account, we've sent a reset code."}
    )
    if not email:
        return generic

    user = User.objects.filter(email__iexact=email, is_active=True).first()
    if user is None:
        logger_auth.info("Password reset requested for an unknown address.")
        return generic
    if emails.throttled(user, EmailOTP.Purpose.RESET):
        # Still generic: revealing "wait a minute" would confirm the account.
        return generic
    emails.send_reset_code(user)
    return generic


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
@throttle_classes([AuthRateThrottle])
def confirm_password_reset(request):
    """Finish a reset with the emailed code and set the new password."""
    serializer = PasswordResetConfirmSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    invalid = Response(
        {"detail": "That code is invalid or has expired. Request a new one."},
        status=status.HTTP_400_BAD_REQUEST,
    )

    user = User.objects.filter(email__iexact=data["email"], is_active=True).first()
    if user is None:
        return invalid
    ok, _reason = emails.verify(user, EmailOTP.Purpose.RESET, data["code"])
    if not ok:
        # Same answer as for an unknown address (see request_password_reset).
        return invalid

    _apply_new_password(user, data["new_password"])
    # Completing a reset proves control of the address, so record it as verified.
    EmailVerification.objects.update_or_create(
        user=user, defaults={"email": user.email}
    )
    logger_auth.info("Password reset completed for user=%s.", user.pk)
    # The code proved control of the address, so it's safe to remind them of
    # the username they sign in with (recognition over recall).
    return Response(
        {
            "detail": "Password updated. Please sign in with your new password.",
            "username": user.username,
        }
    )


# ---- Password change (signed in) ------------------------------------------

@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
@throttle_classes([AuthRateThrottle, SensitiveAuthThrottle])
def change_password(request):
    """Change your own password. Requires the current one.

    The current password is a guessable secret for anyone holding a stolen
    token, so wrong guesses count against a per-account lockout (the same
    mechanism as login) on top of the rate limit."""
    guard = f"pwchange:{request.user.pk}"
    if lockout.is_locked(guard):
        return Response(
            {"detail": "Too many incorrect attempts. Please try again later."},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
            headers={"Retry-After": str(lockout.retry_after())},
        )
    serializer = PasswordChangeSerializer(
        data=request.data, context={"request": request}
    )
    if not serializer.is_valid():
        if "current_password" in serializer.errors:
            lockout.record_failure(guard)
        raise serializers.ValidationError(serializer.errors)
    lockout.clear(guard)
    _apply_new_password(request.user, serializer.validated_data["new_password"])
    logger_auth.info("Password changed for user=%s.", request.user.pk)
    return Response(
        {"detail": "Password updated. Please sign in again."},
        status=status.HTTP_200_OK,
    )


def _apply_new_password(user, raw_password: str) -> None:
    """Set a new password and invalidate everything the old one authorised.

    Dropping the auth token matters: otherwise a session stolen before the change
    keeps working afterwards, which defeats the point of changing it. Outstanding
    reset codes are burned for the same reason.
    """
    user.set_password(raw_password)
    user.save(update_fields=["password"])
    Token.objects.filter(user=user).delete()
    EmailOTP.objects.filter(
        user=user, purpose=EmailOTP.Purpose.RESET, consumed_at__isnull=True
    ).update(consumed_at=timezone.now())
    lockout.clear(user.get_username())


# ---- Catalogue ------------------------------------------------------------

class IsAdminOrReadOnly(permissions.BasePermission):
    """Anyone may read; only staff may create/update/delete catalogue items."""

    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            return True
        return bool(request.user and request.user.is_staff)


class AuthorViewSet(_ProtectedDestroyMixin, viewsets.ModelViewSet):
    serializer_class = AuthorSerializer
    permission_classes = [IsAdminOrReadOnly]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ["name", "bio"]
    ordering_fields = ["name", "id"]
    ordering = ["name"]

    def get_queryset(self):
        # Prefetch the nested books in one query; non-staff only ever see
        # published ones (SEC-2).
        books = Book.objects.select_related("author", "publisher").order_by("title")
        if not (self.request.user and self.request.user.is_staff):
            books = books.filter(is_published=True)
        return Author.objects.prefetch_related(Prefetch("books", queryset=books)).order_by("name")

    def _books_context(self, authors) -> dict:
        """Serializer context with ratings + ownership for every nested book,
        resolved in bulk so the query count doesn't grow with the catalogue
        (PERF-2)."""
        book_ids = [book.id for author in authors for book in author.books.all()]
        ctx = self.get_serializer_context()
        ctx["ratings_by_book"] = ratings_for(book_ids)
        ctx["owned_book_ids"] = owned_book_ids(self.request.user, book_ids)
        ctx.update(book_extras(self.request.user, book_ids))
        return ctx

    def list(self, request, *args, **kwargs):
        # ?fields=name: just the authors, for pickers that don't show their books.
        if request.query_params.get("fields") == "name":
            authors = self.filter_queryset(Author.objects.order_by("name"))
            page = self.paginate_queryset(authors)
            return self.get_paginated_response([
                {"id": a.id, "name": a.name, "bio": a.bio} for a in page
            ])
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        authors = list(page) if page is not None else list(queryset)
        serializer = AuthorSerializer(authors, many=True, context=self._books_context(authors))
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)

    def retrieve(self, request, *args, **kwargs):
        author = self.get_object()
        return Response(AuthorSerializer(author, context=self._books_context([author])).data)

    def protected_delete_message(self, instance) -> str:
        n = instance.books.count()
        return f"{n} book(s) by this author exist — reassign or delete them first."


_TRUTHY = {"1", "true"}


class BookOrderingFilter(filters.OrderingFilter):
    """OrderingFilter that keeps unrated books LAST for ?ordering=±avg_rating.

    Postgres sorts NULL first on DESC, so "Top rated" would open with books
    nobody has reviewed (SQLite does the opposite). Rating ties break on review
    count (more first), then title, so pages are stable across databases."""

    def filter_queryset(self, request, queryset, view):
        ordering = self.get_ordering(request, queryset, view)
        if not ordering:
            return queryset
        terms = []
        for term in ordering:
            name = term.lstrip("-")
            if name == "avg_rating":
                expr = F("avg_rating")
                terms.append(
                    expr.desc(nulls_last=True) if term.startswith("-") else expr.asc(nulls_last=True)
                )
            else:
                terms.append(term)
        if any(t.lstrip("-") == "avg_rating" for t in ordering if isinstance(t, str)):
            terms += [F("review_n").desc(), "title", "id"]
        return queryset.order_by(*terms)


class BookViewSet(_ProtectedDestroyMixin, viewsets.ModelViewSet):
    permission_classes = [IsAdminOrReadOnly]
    # Honour ?page_size= (home shelves ask for 10 covers, not the default 20).
    pagination_class = StandardPagination
    filter_backends = [filters.SearchFilter, BookOrderingFilter]
    # Category, publisher and blurb too, so "productivity" or a publisher's
    # name finds books (recognition over recall). All forward FKs: no duplicates.
    search_fields = [
        "title", "author__name", "category__name", "publisher__display_name", "description",
    ]
    ordering_fields = ["title", "price", "published", "created_at", "id", "avg_rating"]
    ordering = ["title"]

    def get_queryset(self):
        qs = Book.objects.select_related("author", "publisher").all()
        user = self.request.user
        if not (user and user.is_authenticated):
            # The public only ever sees published books.
            qs = qs.filter(is_published=True)
        elif not user.is_staff:
            # Readers also keep what they own after it's unpublished — the
            # library, detail page and progress must agree (UX-2). Subqueries,
            # not joins: joining purchases would multiply the review rows the
            # avg_rating annotation below aggregates over (and need DISTINCT).
            qs = qs.filter(
                Q(is_published=True)
                | Q(publisher__user=user)  # a publisher's own drafts/pending
                | Q(id__in=Purchase.objects.filter(user=user).values("book_id"))
                | Q(
                    id__in=CollectionItem.objects.filter(
                        collection__purchases__user=user
                    ).values("book_id")
                )
            )

        # Catalogue filters for the home page rows (?has_pdf=1 etc.).
        params = self.request.query_params
        if params.get("has_pdf", "").lower() in _TRUTHY:
            qs = qs.exclude(pdf_file="")
        if params.get("has_audio", "").lower() in _TRUTHY:
            qs = qs.exclude(audio_file="")
        if params.get("has_video", "").lower() in _TRUTHY:
            qs = qs.exclude(Q(video_file="") & Q(video_url=""))
        if self.action == "list":
            qs = self._apply_browse_filters(qs, params)
        # Admin book table: ?status=published|draft (staff only; others only
        # ever see published books plus what they own, so it is ignored).
        wanted = (params.get("status") or "").strip().lower()
        if user and user.is_staff and wanted in ("published", "draft"):
            qs = qs.filter(is_published=(wanted == "published"))

        # avg_rating: sortable (?ordering=-avg_rating) and read by the
        # serializer, so no per-book rating query.
        qs = qs.annotate(
            avg_rating=Avg("reviews__rating"), review_n=Count("reviews")
        ).order_by("title")
        if self.action == "retrieve":
            # Everything the detail serializer reads, in a fixed number of
            # queries: the quiz (and just enough of it to know it is playable)
            # and the outside links.
            qs = qs.select_related("quiz").prefetch_related(
                "links", "quiz__questions__choices", "chapters"
            )
        return qs

    @staticmethod
    def _decimal_param(params, name):
        raw = (params.get(name) or "").strip()
        if not raw:
            return None
        try:
            value = Decimal(raw)
        except InvalidOperation:
            raise serializers.ValidationError({name: "Must be a number."})
        if not value.is_finite() or value < 0:
            raise serializers.ValidationError({name: "Must be a non-negative number."})
        return value

    def _apply_browse_filters(self, qs, params):
        """Catalogue browse filters: ?category=<slug> ?format=pdf|audio|video (or a
        comma-separated list, OR) ?price=free|paid ?min_price= ?max_price= ?publisher=<slug>.
        (``format`` needs REST_FRAMEWORK URL_FORMAT_OVERRIDE = None.)"""
        category = (params.get("category") or "").strip()
        if category:
            # A top-level category also covers its sub-categories' books.
            qs = qs.filter(Q(category__slug=category) | Q(category__parent__slug=category))
        publisher = (params.get("publisher") or "").strip()
        if publisher:
            qs = qs.filter(
                publisher__slug=publisher, publisher__status=Publisher.Status.APPROVED
            )
        # ``format`` takes one medium or a comma-separated list (``audio,video``),
        # meaning books that have ANY of them. Unknown entries in a list are
        # ignored; a value with no known medium at all is still a 400.
        raw_fmt = (params.get("format") or "").strip().lower()
        if raw_fmt:
            has_medium = {
                "pdf": ~Q(pdf_file=""),
                "audio": ~Q(audio_file=""),
                "video": ~(Q(video_file="") & Q(video_url="")),
            }
            wanted = [f for f in has_medium if f in {p.strip() for p in raw_fmt.split(",")}]
            if not wanted:
                raise serializers.ValidationError({"format": "Use pdf, audio or video."})
            cond = Q()
            for f in wanted:
                cond |= has_medium[f]
            qs = qs.filter(cond)
        price = (params.get("price") or "").strip().lower()
        if price:
            if price == "free":
                qs = qs.filter(price=0)
            elif price == "paid":
                qs = qs.filter(price__gt=0)
            else:
                raise serializers.ValidationError({"price": "Use free or paid."})
        low, high = self._decimal_param(params, "min_price"), self._decimal_param(params, "max_price")
        if low is not None:
            qs = qs.filter(price__gte=low)
        if high is not None:
            qs = qs.filter(price__lte=high)
        return qs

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
        # Ratings come from the avg_rating annotation (no extra query).
        ctx["ratings_by_book"] = {
            book.id: round(book.avg_rating, 1)
            for book in objects
            if book.avg_rating is not None
        }
        ctx["owned_book_ids"] = owned_book_ids(request.user, book_ids)
        # review_count rides on the same annotation as the rating (no extra query).
        ctx.update(
            book_extras(
                request.user, book_ids,
                review_counts={book.id: book.review_n for book in objects},
            )
        )

        serializer = BookListSerializer(objects, many=True, context=ctx)
        if page is not None:
            response = self.get_paginated_response(serializer.data)
            # Typo tolerance (Postel): a search that finds nothing gets a
            # "Did you mean …?" suggestion. Only added when ?search= is used, so
            # every other caller sees the same shape as before.
            term = (request.query_params.get("search") or "").strip()
            if term:
                response.data["did_you_mean"] = (
                    self._did_you_mean(term) if not objects and self.paginator.page.number == 1 else None
                )
            return response
        return Response(serializer.data)

    def _did_you_mean(self, term: str) -> str | None:
        """Closest title/author to a search that matched nothing (difflib, so it
        works the same on SQLite and Postgres). Whole-phrase match first, then a
        word-by-word correction against the catalogue's vocabulary."""
        import difflib
        import re

        rows = list(
            self.get_queryset().order_by().values_list("title", "author__name")[:3000]
        )
        phrases: dict[str, str] = {}
        for title, author in rows:
            for text in (title, author):
                if text:
                    phrases.setdefault(text.lower(), text)
        needle = term.lower()
        best = difflib.get_close_matches(needle, list(phrases), n=1, cutoff=0.6)
        if best and best[0] != needle:
            return phrases[best[0]]

        vocab = sorted({w for p in phrases for w in re.findall(r"[\w']+", p) if len(w) >= 3})
        words = needle.split()
        fixed, changed = [], False
        for word in words:
            if len(word) < 3 or word in vocab:
                fixed.append(word)
                continue
            close = difflib.get_close_matches(word, vocab, n=1, cutoff=0.75)
            if close:
                fixed.append(close[0])
                changed = True
            else:
                fixed.append(word)
        if not changed:
            return None
        suggestion = " ".join(fixed)
        # Only offer it if every word now appears in some title/author.
        if all(any(w in p for p in phrases) for w in fixed):
            return suggestion
        return None

    def protected_delete_message(self, instance) -> str:
        n = instance.purchases.count()
        return f"{n} reader(s) own this book — unpublish it instead of deleting."

    # -- Bulk add (admin)--------------------------------------------------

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
            seconds = serializer.validated_data.pop("active_seconds", 0)
            # Which format this save came from, for "continue" buttons and emails.
            data = serializer.validated_data
            medium = (
                "listen" if "audio_position" in data
                else "watch" if "video_position" in data
                else "read" if "last_page" in data
                else None
            )
            serializer.save(**({"last_medium": medium} if medium else {}))
            # One cheap upsert per save: feeds the reading streak and daily goal.
            activity.record(request.user, seconds=seconds)
            return Response(serializer.data)
        return Response(ReadingProgressSerializer(obj).data)

    # -- Quiz ---------------------------------------------------------------

    def _quiz_for_reader(self, request, pk):
        """(book, quiz, questions) or an error Response: readers only, and only
        books that actually have a playable quiz."""
        book = self.get_object()
        if not user_owns_book(request.user, book):
            return None, Response(
                {"detail": "Buy this book to take its quiz."},
                status=status.HTTP_403_FORBIDDEN,
            )
        quiz = quizzes.get_quiz(book)
        questions = quizzes.playable_questions(quiz) if quiz else []
        if not questions:
            return None, Response(
                {"detail": "This book has no quiz yet."}, status=status.HTTP_404_NOT_FOUND
            )
        return (quiz, questions), None

    @action(detail=True, methods=["get"], permission_classes=[permissions.IsAuthenticated])
    def quiz(self, request, pk=None):
        found, error = self._quiz_for_reader(request, pk)
        if error:
            return error
        quiz, questions = found
        return Response(quizzes.quiz_payload(request.user, quiz, questions))

    @action(
        detail=True,
        methods=["post"],
        url_path="quiz/submit",
        permission_classes=[permissions.IsAuthenticated],
    )
    def quiz_submit(self, request, pk=None):
        found, error = self._quiz_for_reader(request, pk)
        if error:
            return error
        quiz, questions = found
        try:
            result = quizzes.grade(request.user, quiz, questions, request.data.get("answers"))
        except quizzes.QuizInputError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(result)

    @action(
        detail=True,
        methods=["get", "post"],
        permission_classes=[permissions.IsAuthenticated],
    )
    def checkpoint(self, request, pk=None):
        """End-of-chapter practice. GET ``?chapter=<id>`` -> that chapter's
        questions (no answers); POST ``{question, choice}`` -> right/wrong with
        the explanation. Never recorded as a quiz attempt."""
        found, error = self._quiz_for_reader(request, pk)
        if error:
            return error
        quiz, _ = found
        if request.method == "POST":
            try:
                result = quizzes.check_answer(
                    quiz, request.data.get("question"), request.data.get("choice")
                )
            except quizzes.QuizInputError as exc:
                return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
            return Response(result)
        chapter_id = int_param(request, "chapter")
        if chapter_id is None:
            return Response(
                {"detail": "Say which chapter: ?chapter=<id>."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(quizzes.checkpoint_payload(quizzes.checkpoint_questions(quiz, chapter_id)))

    # -- Protected file streaming -----------------------------------------

    @action(
        detail=True,
        methods=["get"],
        permission_classes=[permissions.AllowAny],
        throttle_classes=[MediaStreamThrottle],
    )
    def file(self, request, pk=None):
        return self._stream(request, pk, "pdf")

    @action(
        detail=True,
        methods=["get"],
        permission_classes=[permissions.AllowAny],
        throttle_classes=[MediaStreamThrottle],
    )
    def audio(self, request, pk=None):
        return self._stream(request, pk, "audio")

    @action(
        detail=True,
        methods=["get"],
        permission_classes=[permissions.AllowAny],
        throttle_classes=[MediaStreamThrottle],
    )
    def video(self, request, pk=None):
        return self._stream(request, pk, "video")

    @action(
        detail=True,
        methods=["get"],
        permission_classes=[permissions.AllowAny],
        throttle_classes=[MediaStreamThrottle],
    )
    def captions(self, request, pk=None):
        return self._stream(request, pk, "captions")

    @action(
        detail=True,
        methods=["post"],
        url_path="media-ticket",
        permission_classes=[permissions.IsAuthenticated],
        throttle_classes=[UserRateThrottle, MediaTicketThrottle],
    )
    def media_ticket(self, request, pk=None):
        """Mint a short-lived, scoped ticket for streaming one medium.

        Body/query: ``kind`` in {pdf, audio, video}. The caller must already own
        the book — this is the ownership gate; the streaming endpoint then only
        has to verify the signature (audit H3).
        """
        book = get_object_or_404(self.get_queryset(), pk=pk)
        kind = request.data.get("kind") or request.query_params.get("kind") or "pdf"
        if kind not in ("pdf", "audio", "video", "captions"):
            return Response(
                {"detail": "kind must be 'pdf', 'audio', 'video' or 'captions'."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not user_owns_book(request.user, book):
            return Response(
                {"detail": "You do not own this book."},
                status=status.HTTP_403_FORBIDDEN,
            )
        # One line per ticket = one countable open/download (ops can grep or
        # ship these to a log drain; no ticket value is ever logged).
        logger_media.info(
            "media_ticket user_id=%s book_id=%s kind=%s", request.user.pk, book.id, kind
        )
        return Response(
            {
                "ticket": make_media_ticket(request.user, book.id, kind),
                "expires_in": ttl_seconds(),
            }
        )

    def _stream(self, request, pk, kind):
        # AllowAny on the action so we can resolve a ?ticket= param ourselves.
        try:
            book_id = int(pk)
        except (TypeError, ValueError):
            raise Http404("No such book.")
        # Tell resolve_media_user what this request is for, so a ticket minted
        # for book A / audio can't be replayed against book B / pdf. Set from the
        # URL (not a DB row) because we need the resolved user *before* we can
        # decide whether a draft is visible.
        request._media_book_id = book_id
        request._media_kind = kind

        user = resolve_media_user(request)
        # Non-staff only ever reach published books (audit M1) — a draft must not
        # be streamable even by someone who managed to buy it.
        qs = Book.objects.select_related("publisher").all()
        if not (user and user.is_staff):
            published = Q(is_published=True)
            if user and user.is_authenticated:
                # Publishers can preview their own unpublished uploads.
                published |= Q(publisher__user=user)
            qs = qs.filter(published)
        book = get_object_or_404(qs, pk=book_id)
        if not user_owns_book(user, book):
            return Response(
                {"detail": "You do not own this book."},
                status=status.HTTP_403_FORBIDDEN,
            )
        # Video may be hosted externally — redirect owners to the CDN URL.
        if kind == "video" and book.video_url:
            # Harden the redirect too: without this the ticket-bearing URL is the
            # Referer for the cross-origin hop (audit L5).
            return _harden_media_headers(HttpResponseRedirect(book.video_url))
        field = {
            "pdf": book.pdf_file,
            "audio": book.audio_file,
            "video": book.video_file,
            "captions": book.video_captions,
        }[kind]
        if not field:
            raise Http404(f"No {kind} available for this book.")
        return stream_protected_file(request, field, field.name)


# ---- Library --------------------------------------------------------------

def _readable_book_filter(user) -> Q:
    """Q matching the books ``user`` has acquired: bought directly, inside a
    purchased collection, or inside a published free (open) collection - the
    same rules as store/access.py, expressed as ``id IN (subquery)`` so the
    database does the work. (Staff/publisher read-anything rules are layered on
    top by the callers that want them.)"""
    return (
        Q(id__in=Purchase.objects.filter(user=user).values("book_id"))
        | Q(
            id__in=CollectionItem.objects.filter(
                collection__purchases__user=user
            ).values("book_id")
        )
        | Q(
            id__in=CollectionItem.objects.filter(
                collection__is_published=True,
                collection__is_open=True,
                book__is_published=True,
            ).values("book_id")
        )
    )


class LibraryView(APIView):
    """Books the current user owns, each paired with their reading progress.

    A book can be bought directly, come with a purchased collection, or sit in a
    free (open) collection (UX-3). When it qualifies several ways the stronger
    claim wins (purchase > collection > free) and, within one source, the
    earliest date.

    The ownership set, the "when/how" of each book, the ordering and the page are
    all computed in the database; only the requested page of books is loaded and
    serialized, so a 5,000-book library costs the same as a 5-book one.

    Query params: ``?q=`` (title/author contains), ``?kind=pdf|audio|video`` (books
    that have that medium), ``?status=in_progress|not_started|finished`` (reading
    state, as the frontend's libraryStatus() defines it) and
    ``?ordering=added|recent|title``. ``added`` (default)
    is newest acquisition first; ``recent`` is last opened first (never-opened last,
    then by acquisition); ``title`` is A-Z. Each entry carries ``last_opened_at``.
    """

    permission_classes = [permissions.IsAuthenticated]
    ORDERINGS = ("added", "recent", "title")
    STATUSES = ("in_progress", "not_started", "finished")
    # Progress percent from which a book counts as finished (lib/progressDetail.ts).
    FINISHED_PERCENT = 99

    def get(self, request):
        user = request.user
        params = request.query_params
        ordering = (params.get("ordering") or "added").strip().lower()
        if ordering not in self.ORDERINGS:
            raise serializers.ValidationError(
                {"ordering": f"Use one of: {', '.join(self.ORDERINGS)}."}
            )
        kind = (params.get("kind") or "").strip().lower()
        if kind and kind not in ("pdf", "audio", "video"):
            raise serializers.ValidationError({"kind": "Use pdf, audio or video."})
        status = (params.get("status") or "").strip().lower()
        if status and status not in self.STATUSES:
            raise serializers.ValidationError(
                {"status": f"Use one of: {', '.join(self.STATUSES)}."}
            )
        search = (params.get("q") or "").strip()
        last_opened = Subquery(
            ReadingProgress.objects.filter(user=user, book=OuterRef("pk")).values("updated_at")[:1]
        )
        progress_percent = Subquery(
            ReadingProgress.objects.filter(user=user, book=OuterRef("pk")).values("percent")[:1]
        )
        purchase_at = Subquery(
            Purchase.objects.filter(user=user, book=OuterRef("pk")).values("purchased_at")[:1]
        )
        collection_at = Subquery(
            CollectionPurchase.objects.filter(
                user=user, collection__items__book=OuterRef("pk")
            )
            .order_by("purchased_at")
            .values("purchased_at")[:1]
        )
        free_at = Subquery(
            CollectionItem.objects.filter(
                book=OuterRef("pk"),
                collection__is_published=True,
                collection__is_open=True,
                book__is_published=True,  # drafts in a free shelf aren't browsable
            )
            .order_by("collection__created_at")
            .values("collection__created_at")[:1]
        )
        books = (
            Book.objects.filter(_readable_book_filter(user))
            .select_related("author", "publisher")
            .annotate(
                _purchase_at=purchase_at, _collection_at=collection_at, _free_at=free_at,
                last_opened_at=last_opened, _percent=progress_percent,
            )
            .annotate(
                acquired_at=Coalesce(
                    "_purchase_at", "_collection_at", "_free_at", output_field=DateTimeField()
                ),
                acquired_source=Case(
                    When(_purchase_at__isnull=False, then=Value("purchase")),
                    When(_collection_at__isnull=False, then=Value("collection")),
                    default=Value("free"),
                ),
            )
        )
        if search:
            books = books.filter(
                Q(title__icontains=search) | Q(author__name__icontains=search)
            )
        if kind == "pdf":
            books = books.exclude(pdf_file="")
        elif kind == "audio":
            books = books.exclude(audio_file="")
        elif kind == "video":
            books = books.exclude(Q(video_file="") & Q(video_url=""))
        # Same states as the frontend's libraryStatus() (lib/progressDetail.ts):
        # finished at >= 99%; in progress once there is a progress row (it was
        # opened, so last_opened_at is set) below that; otherwise not started.
        if status == "finished":
            books = books.filter(_percent__gte=self.FINISHED_PERCENT)
        elif status == "in_progress":
            books = books.filter(
                last_opened_at__isnull=False, _percent__lt=self.FINISHED_PERCENT
            )
        elif status == "not_started":
            books = books.filter(last_opened_at__isnull=True)
        if ordering == "recent":
            books = books.order_by(
                F("last_opened_at").desc(nulls_last=True), "-acquired_at", "-id"
            )
        elif ordering == "title":
            books = books.order_by(Lower("title"), "id")
        else:
            books = books.order_by("-acquired_at", "-id")
        paginator = StandardPagination()
        page = paginator.paginate_queryset(books, request, view=self)
        page_ids = [b.id for b in page]
        progress_by_book = {
            p.book_id: p
            for p in ReadingProgress.objects.filter(user=user, book_id__in=page_ids)
        }
        entries = [
            {
                "book": book,
                "progress": progress_by_book.get(book.id),
                "purchased_at": book.acquired_at,
                "source": book.acquired_source,
                "last_opened_at": book.last_opened_at,
            }
            for book in page
        ]
        # Bulk ratings, and every listed book is readable by definition, so
        # the nested BookListSerializer runs no per-book query (PERF-1).
        ratings, review_counts = ratings_and_counts(page_ids)
        context = {
            "request": request,
            "ratings_by_book": ratings,
            "owned_book_ids": set(page_ids),
            **book_extras(user, page_ids, review_counts=review_counts),
        }
        serializer = LibraryEntrySerializer(entries, many=True, context=context)
        return paginator.get_paginated_response(serializer.data)


MANIFEST_MAX_ITEMS = 500
_MANIFEST_KINDS = (
    # (kind, Book field, URL segment)
    ("pdf", "pdf_file", "file"),
    ("audio", "audio_file", "audio"),
    ("video", "video_file", "video"),
)


def _manifest_kind(book, kind, field_name, segment):
    """One ``kinds`` entry for a stored file, or None when there is nothing
    usable (no file, or the file has gone missing from disk)."""
    field = getattr(book, field_name)
    if not field:
        return None
    if _is_local_storage(field.storage):
        try:
            stat = os.stat(field.path)
        except (OSError, ValueError):
            return None  # row says there's a file, the disk disagrees
        size, version = stat.st_size, f"{stat.st_size}-{int(stat.st_mtime)}"
        modified = datetime.fromtimestamp(stat.st_mtime, tz=dt_timezone.utc)
    else:
        # Remote storage: a HEAD per file per request would be slow. Uploads
        # never overwrite (the storage renames on collision), so the object key
        # changes whenever the file does and works as the version.
        size, version, modified = None, os.path.basename(field.name), None
    return (
        {
            "kind": kind,
            "size": size,
            "version": version,
            "path": f"/api/books/{book.id}/{segment}/",
        },
        modified,
    )


class OfflineManifestView(APIView):
    """GET /api/library/offline-manifest/ - what this user could keep offline.

    One item per book they may read (library rules + staff + their own publisher
    books), with the protected files that exist and a ``version`` per file so the
    client knows when its downloaded copy is stale. Unpublished books are left out
    for non-staff because the stream endpoints refuse them anyway. A book whose
    video is an external link reports ``external_video`` instead of a ``video``
    kind (the stream endpoint just redirects there). Newest 500; no pagination.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        qs = Book.objects.all()
        if not user.is_staff:
            qs = qs.filter(
                Q(is_published=True) | Q(publisher__user=user)
            ).filter(_readable_book_filter(user) | Q(publisher__user=user))
        qs = qs.order_by("-updated_at", "-id")[:MANIFEST_MAX_ITEMS]

        items = []
        for book in qs:
            kinds, updated = [], book.updated_at
            for kind, field_name, segment in _MANIFEST_KINDS:
                if kind == "video" and book.video_url:
                    continue  # the stream endpoint redirects to the external URL
                found = _manifest_kind(book, kind, field_name, segment)
                if found is None:
                    continue
                entry, modified = found
                kinds.append(entry)
                if modified is not None and modified > updated:
                    updated = modified
            thumb = None
            if book.cover_thumb:
                thumb = request.build_absolute_uri(book.cover_thumb.url)
            items.append(
                {
                    "book_id": book.id,
                    "title": book.title,
                    "cover_thumb": thumb,
                    "updated_at": updated.isoformat(),
                    "kinds": kinds,
                    "external_video": bool(book.video_url),
                }
            )
        return Response(
            {"generated_at": timezone.now().isoformat(), "items": items}
        )


# ---- Reading aids ---------------------------------------------------------

class _OwnedByUserViewSet(viewsets.ModelViewSet):
    """Base for per-user resources (bookmarks, annotations): always scoped to the
    requesting user, optionally filtered by ?book=, and requires book ownership
    to create."""

    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None  # per-book lists are returned as plain arrays

    def get_queryset(self):
        qs = self.queryset.filter(user=self.request.user)
        book_id = int_param(self.request, "book")
        if book_id is not None:
            qs = qs.filter(book_id=book_id)
        return qs

    def perform_create(self, serializer):
        book = serializer.validated_data["book"]
        if not user_owns_book(self.request.user, book):
            raise PermissionDenied("You do not own this book.")
        serializer.save(user=self.request.user)

    def perform_update(self, serializer):
        # Re-check ownership: a PATCH could otherwise move the item onto a
        # book the user doesn't own (SEC-6).
        book = serializer.validated_data.get("book", serializer.instance.book)
        if not user_owns_book(self.request.user, book):
            raise PermissionDenied("You do not own this book.")
        serializer.save()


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
    pagination_class = ReviewPagination

    def get_queryset(self):
        qs = super().get_queryset()
        book_id = int_param(self.request, "book")
        if book_id is not None:
            qs = qs.filter(book_id=book_id)
        # ?mine=1 -> just my own review, so "edit your review" works even when it
        # isn't on the first page of a busy book.
        user = self.request.user
        if self.request.query_params.get("mine") in ("1", "true") and user.is_authenticated:
            qs = qs.filter(user=user)
        return qs

    def _is_owner_or_staff(self, review) -> bool:
        user = self.request.user
        return review.user_id == user.id or user.is_staff

    def perform_create(self, serializer):
        book = serializer.validated_data["book"]
        if not user_owns_book(self.request.user, book):
            raise PermissionDenied("You can only review books you own.")
        # A publisher reads their own books for free; rating them would be
        # self-promotion, so only real readers may review.
        if book.publisher_id and book.publisher.user_id == self.request.user.id:
            raise PermissionDenied("You can't review your own book.")
        # user comes from the serializer's HiddenField (CurrentUserDefault).
        serializer.save()

    def perform_update(self, serializer):
        # Authors edit their own review; staff may moderate any.
        if not self._is_owner_or_staff(serializer.instance):
            raise PermissionDenied("You can only edit your own review.")
        # ...and may not re-point it at a book they don't own (audit M5).
        book = serializer.validated_data.get("book")
        if book is not None and not user_owns_book(self.request.user, book):
            raise PermissionDenied("You can only review books you own.")
        # Keep the original author even when staff edit it (the HiddenField
        # would otherwise hand the review to the editor on a PUT).
        serializer.save(user=serializer.instance.user)

    def perform_destroy(self, instance):
        # Without this anyone signed in could delete anyone's review (SEC-1).
        if not self._is_owner_or_staff(instance):
            raise PermissionDenied("You can only delete your own review.")
        instance.delete()

# ---- Collections ----------------------------------------------------------

class CollectionViewSet(_ProtectedDestroyMixin, viewsets.ModelViewSet):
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
        qs = Collection.objects.prefetch_related(
            "items__book__author", "items__book__publisher"
        ).all()
        user = self.request.user
        if not (user and user.is_authenticated):
            # The public never sees draft (unpublished) collections.
            qs = qs.filter(is_published=True)
        elif not user.is_staff:
            # ...but a buyer keeps a bundle that was unpublished later (UX-2).
            qs = qs.filter(
                Q(is_published=True)
                | Q(id__in=CollectionPurchase.objects.filter(user=user).values("collection_id"))
            )
        return qs

    def protected_delete_message(self, instance) -> str:
        n = instance.purchases.count()
        return f"{n} reader(s) bought this collection — unpublish it instead."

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
        ).prefetch_related("items__book__author", "items__book__publisher")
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
            "items__book__author", "items__book__publisher"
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
    A ₹0 book is granted on the spot: ``provider`` is ``"free"`` with
    ``status: "paid"`` and there is nothing to verify.
    """

    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "payments"

    def post(self, request):
        body = CheckoutRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)  # junk ids -> 400, not 500 (ROB-3)
        data = body.validated_data
        # An unconfirmed address can't buy (staff and address-less accounts are
        # exempt — see emails.requires_verification).
        if emails.requires_verification(request.user):
            return Response(
                {
                    "detail": "Please verify your email address before buying.",
                    "code": "email_not_verified",
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        # Drafts are hidden from the catalogue, so a guessed pk/slug must 404
        # rather than confirm one exists (audit M1). Staff can still resolve
        # them; the publish / in-stock / price rules themselves live in
        # commerce (SEC-3, DATA-8) so every entry point shares them.
        visible_books = Book.objects.all()
        visible_collections = Collection.objects.all()
        if not request.user.is_staff:
            visible_books = visible_books.filter(is_published=True)
            visible_collections = visible_collections.filter(is_published=True)
        try:
            if data["item_type"] == "book":
                book = get_object_or_404(visible_books, pk=data["book_id"])
                payment = commerce.start_book_checkout(
                    request.user, book, promo_code=data.get("promo_code") or None
                )
            else:
                collection = get_object_or_404(
                    visible_collections, slug=data["collection_slug"]
                )
                payment = commerce.start_collection_checkout(
                    request.user, collection, promo_code=data.get("promo_code") or None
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
        if payment.promo_code:
            # Same decimal-rupee string format as ``amount_display``; ``amount``
            # above is already the discounted figure that will be charged.
            discount = payment.discount_amount or 0
            common.update(
                {
                    "promo_code": payment.promo_code,
                    "discount_display": str(discount),
                    "original_display": str(payment.amount + discount),
                }
            )
        if payment.gateway == Payment.Gateway.RAZORPAY:
            return {
                **common,
                "provider": "razorpay",
                "key_id": payments.key_id(),
                "name": getattr(settings, "PAYMENTS_BUSINESS_NAME", "Vaasi"),
                "prefill": {
                    "name": request.user.get_full_name() or request.user.username,
                    "email": request.user.email or "",
                },
            }
        if payment.gateway == Payment.Gateway.FREE:
            # ₹0 item: already granted — the browser skips verify (UX-1).
            return {**common, "provider": "free", "status": "paid"}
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
        if payment.status == Payment.Status.REFUNDED:
            return Response(
                {"detail": "This payment was refunded."},
                status=status.HTTP_400_BAD_REQUEST,
            )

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

        elif event_type == "payment.failed" and order_id:
            # Declined / abandoned: close the row instead of leaving it
            # CREATED forever (PAY-1). Never downgrades a PAID payment.
            payment = Payment.objects.filter(gateway_order_id=order_id).first()
            if payment and payment.status == Payment.Status.CREATED:
                pay_entity = event.get("payload", {}).get("payment", {}).get("entity", {})
                reason = (pay_entity.get("error_description") or "Payment failed")[:300]
                commerce.mark_failed(payment, reason)
            elif not payment:
                logger.warning("payment.failed webhook for unknown order %s", order_id)

        elif event_type == "refund.processed":
            # Money went back; commerce keeps access (an ops decision).
            payment = self._payment_for_refund(event)
            if payment:
                refund = event.get("payload", {}).get("refund", {}).get("entity", {})
                try:
                    refunded = int(refund["amount"]) if refund.get("amount") is not None else None
                except (TypeError, ValueError):
                    refunded = None
                commerce.mark_refunded(payment, refunded_paise=refunded)
            else:
                logger.warning("refund.processed webhook for an unknown payment")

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
    def _payment_for_refund(event: dict) -> Payment | None:
        """The Payment a refund event refers to: by the embedded payment's
        order id when present, else by the refund's ``payment_id``."""
        payload = event.get("payload", {})
        pay_entity = payload.get("payment", {}).get("entity", {})
        refund_entity = payload.get("refund", {}).get("entity", {})
        if pay_entity.get("order_id"):
            payment = Payment.objects.filter(gateway_order_id=pay_entity["order_id"]).first()
            if payment:
                return payment
        gateway_payment_id = refund_entity.get("payment_id") or pay_entity.get("id")
        if not gateway_payment_id:
            return None
        return Payment.objects.filter(gateway_payment_id=gateway_payment_id).first()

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

    # Razorpay orders can in theory still be paid after this; if that happens the
    # webhook completes the payment from FAILED just the same (complete_payment
    # only short-circuits on PAID), so closing stale rows here loses nothing.
    STALE_AFTER = timedelta(hours=24)

    def get(self, request):
        Payment.objects.filter(
            user=request.user,
            status=Payment.Status.CREATED,
            created_at__lt=timezone.now() - self.STALE_AFTER,
        ).update(status=Payment.Status.FAILED, error_message="Expired before payment.")
        qs = Payment.objects.filter(user=request.user).select_related("book", "collection")
        paginator = StandardPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(PaymentSerializer(page, many=True).data)


class PaymentDetailView(APIView):
    """One of the current user's own payments — backs the printable receipt."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        payment = get_object_or_404(
            Payment.objects.select_related("book", "collection"), pk=pk, user=request.user
        )
        return Response(PaymentSerializer(payment).data)


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def payment_config(request):
    """How checkout will behave right now, so the screen can say so up front:
    ``live`` (Razorpay), ``dev`` (no-charge test purchases) or ``unavailable``."""
    return Response({"mode": payments.mode(), "currency": payments.currency()})


# ---- Admin console --------------------------------------------------------

class IsSuperUser(permissions.BasePermission):
    """Only superusers. Managing accounts is a strictly higher privilege than
    editing the catalogue — see IsSuperUserOrStaffReadOnly."""

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_superuser)


class IsSuperUserOrStaffReadOnly(permissions.BasePermission):
    """Staff may *view* the user list; only superusers may change it.

    Previously any ``is_staff`` account could promote itself and others, delete
    users, and thereby take the whole platform — one flag conflated "catalogue
    editor" with "account administrator" (audit M7). Splitting it means a
    compromised editor account can't escalate.
    """

    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return False
        if request.user.is_superuser:
            return True
        return bool(request.user.is_staff and request.method in permissions.SAFE_METHODS)


class AdminUserViewSet(_ProtectedDestroyMixin, viewsets.ModelViewSet):
    """Staff-only user management: list/search, promote/demote, (de)activate,
    and delete. Several guards prevent an admin from locking themselves out."""

    serializer_class = AdminUserSerializer
    permission_classes = [IsSuperUserOrStaffReadOnly]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ["username", "email"]
    ordering_fields = ["username", "date_joined", "id", "purchase_count"]
    ordering = ["-date_joined"]
    # No create: AdminUserSerializer has no password field, so POST could only
    # ever mint a login-less account with an unusable password (audit L2).
    # Accounts are created by registration or `createsuperuser`.
    http_method_names = ["get", "patch", "put", "delete", "head", "options"]

    def get_queryset(self):
        qs = User.objects.select_related("email_verification").annotate(
            purchase_count=Count("purchases")
        )
        # ?is_staff=true|false and ?is_active=true|false (anything else: ignored).
        for flag in ("is_staff", "is_active"):
            raw = (self.request.query_params.get(flag) or "").strip().lower()
            if raw in ("true", "1"):
                qs = qs.filter(**{flag: True})
            elif raw in ("false", "0"):
                qs = qs.filter(**{flag: False})
        return qs

    def _guard_superuser(self, target):
        # Plain staff can't demote, deactivate or delete a superuser (SEC-5).
        if target.is_superuser and not self.request.user.is_superuser:
            raise PermissionDenied("Only a superuser can change a superuser.")

    def perform_update(self, serializer):
        target = serializer.instance
        self._guard_superuser(target)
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
        self._guard_superuser(target)
        if target.is_superuser:
            return Response(
                {"detail": "Superusers can't be deleted from the admin console."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Payments are PROTECTed: the mixin turns that into a 409 (DATA-6).
        return super().destroy(request, *args, **kwargs)

    def protected_delete_message(self, instance) -> str:
        return "This user has order history — deactivate the account instead."


class AdminStatsView(APIView):
    """Dashboard numbers for the admin home page."""

    permission_classes = [permissions.IsAdminUser]

    def get(self, request):
        recent = (
            Purchase.objects.select_related("user", "book")
            .order_by("-purchased_at")[:8]
        )
        # Revenue is the authoritative money record: PAID payments through a
        # real gateway (exclude the no-charge developer checkout and ₹0 free
        # grants). Reading it from Payment (not Purchase.price_paid) keeps
        # them out of the figure and drops refunded payments. (Audit L2.)
        real_paid = Payment.objects.filter(status=Payment.Status.PAID).exclude(
            gateway__in=[Payment.Gateway.DEV, Payment.Gateway.FREE]
        )
        revenue = real_paid.aggregate(s=Sum("amount"))["s"] or 0
        # Last 7 days vs the 7 before, by order time, for a trend on the
        # dashboard's headline number.
        now = timezone.now()
        week = timedelta(days=7)
        revenue_7d = (
            real_paid.filter(created_at__gte=now - week).aggregate(s=Sum("amount"))["s"] or 0
        )
        revenue_prev_7d = (
            real_paid.filter(created_at__gte=now - 2 * week, created_at__lt=now - week)
            .aggregate(s=Sum("amount"))["s"]
            or 0
        )
        books = Book.objects.aggregate(
            total=Count("id"),
            published=Count("id", filter=Q(is_published=True)),
            drafts=Count("id", filter=Q(is_published=False)),
            pending=Count("id", filter=Q(review_status=Book.ReviewStatus.PENDING)),
            with_pdf=Count("id", filter=~Q(pdf_file="")),
            with_audio=Count("id", filter=~Q(audio_file="")),
            with_video=Count("id", filter=~(Q(video_file="") & Q(video_url=""))),
        )
        people = User.objects.aggregate(
            total=Count("id"), staff=Count("id", filter=Q(is_staff=True))
        )
        return Response(
            {
                "books": books["total"],
                "published_books": books["published"],
                "draft_books": books["drafts"],
                "pending_publishers": Publisher.objects.filter(
                    status=Publisher.Status.PENDING
                ).count(),
                "pending_books": books["pending"],
                "publisher_balance_due": str(
                    publishing_money(
                        EarningEntry.objects.filter(payout__isnull=True).aggregate(
                            s=Sum("net")
                        )["s"]
                        or 0
                    )
                ),
                "collections": Collection.objects.count(),
                "users": people["total"],
                "staff": people["staff"],
                "purchases": Purchase.objects.count()
                + CollectionPurchase.objects.count(),
                "revenue": revenue,
                "revenue_7d": revenue_7d,
                "revenue_prev_7d": revenue_prev_7d,
                "with_pdf": books["with_pdf"],
                "with_audio": books["with_audio"],
                "with_video": books["with_video"],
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
        # Validate the whole body before any network call (ROB-7): bad price,
        # empty or over-long url list (max MAX_YOUTUBE_IMPORT_URLS) -> 400.
        data = request.data.copy()  # QueryDict.copy() is mutable; dicts copy too
        if data.get("price") in ("", None):
            data.pop("price", None)  # the form sends "" for "free"
        body = YouTubeImportRequestSerializer(data=data)
        body.is_valid(raise_exception=True)
        urls = body.validated_data["urls"]
        price = body.validated_data["price"]
        is_published = body.validated_data["is_published"]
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

            # Author.name isn't unique — reuse the oldest match (ROB-6).
            author = (
                Author.objects.filter(name__iexact=info["author_name"]).order_by("id").first()
                or Author.objects.create(name=info["author_name"])
            )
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
