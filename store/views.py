import mimetypes
import re
from datetime import date

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.db import IntegrityError
from django.db.models import Count, Q, Sum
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
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from .access import user_can_read
from .models import (
    Annotation,
    Author,
    Book,
    Bookmark,
    Collection,
    CollectionItem,
    CollectionPurchase,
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
    CollectionPurchaseSerializer,
    CollectionWriteSerializer,
    LibraryEntrySerializer,
    PurchaseSerializer,
    ReadingProgressSerializer,
    RegisterSerializer,
    ReviewSerializer,
    UserSerializer,
)
from .youtube import download_bytes, fetch_oembed

User = get_user_model()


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
            return Token.objects.select_related("user").get(key=key).user
        except Token.DoesNotExist:
            return None
    return None


RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)")
CHUNK = 8192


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
        return resp

    match = RANGE_RE.match(range_header)
    if not match:
        return FileResponse(file_field.open("rb"), content_type=content_type)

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
    return resp


# ---- Auth -----------------------------------------------------------------

@api_view(["POST"])
@permission_classes([permissions.AllowAny])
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

    def post(self, request, *args, **kwargs):
        serializer = self.serializer_class(
            data=request.data, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]
        token, _ = Token.objects.get_or_create(user=user)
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

    # -- Bulk add (admin) --------------------------------------------------

    @action(detail=False, methods=["post"], permission_classes=[permissions.IsAdminUser])
    def bulk(self, request):
        """Create many books at once from a list of metadata rows.

        Body: {"books": [{"title", "author_name"|"author", "price", ...}, ...]}
        Files aren't accepted here — add media afterwards by editing a book.
        Returns the created books plus a per-row error list (partial success).
        """
        items = request.data.get("books") or []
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

    @action(detail=True, methods=["post"], permission_classes=[permissions.IsAuthenticated])
    def purchase(self, request, pk=None):
        """Simulated purchase: instantly grants ownership, records the price."""
        book = self.get_object()
        try:
            purchase = Purchase.objects.create(
                user=request.user, book=book, price_paid=book.price
            )
        except IntegrityError:
            return Response(
                {"detail": "You already own this book."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(
            PurchaseSerializer(purchase).data, status=status.HTTP_201_CREATED
        )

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
        qs = Collection.objects.prefetch_related("items__book").all()
        # Non-staff never see draft (unpublished) collections.
        if not (self.request.user and self.request.user.is_staff):
            qs = qs.filter(is_published=True)
        return qs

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
        data = CollectionListSerializer(
            qs, many=True, context={"request": request}
        ).data
        return Response(data)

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
        data = CollectionListSerializer(
            qs,
            many=True,
            context={
                "request": request,
                "include_progress": True,
                "progress_by_book": progress,
            },
        ).data
        return Response(data)

    @action(detail=True, methods=["post"], permission_classes=[permissions.IsAuthenticated])
    def purchase(self, request, slug=None):
        """Buy the whole collection — grants read access to all its books."""
        collection = self.get_object()
        if collection.is_open:
            return Response(
                {"detail": "This collection is free — no purchase needed."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if collection.price <= 0:
            return Response(
                {"detail": "This collection isn't sold as a bundle."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            purchase = CollectionPurchase.objects.create(
                user=request.user, collection=collection, price_paid=collection.price
            )
        except IntegrityError:
            return Response(
                {"detail": "You already own this collection."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(
            CollectionPurchaseSerializer(purchase).data,
            status=status.HTTP_201_CREATED,
        )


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
        book_revenue = Purchase.objects.aggregate(s=Sum("price_paid"))["s"] or 0
        collection_revenue = (
            CollectionPurchase.objects.aggregate(s=Sum("price_paid"))["s"] or 0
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
                "revenue": book_revenue + collection_revenue,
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
