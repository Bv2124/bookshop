import mimetypes
import re

from django.contrib.auth import get_user_model
from django.db import IntegrityError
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
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    Annotation,
    Author,
    Book,
    Bookmark,
    Purchase,
    ReadingProgress,
    Review,
)
from .serializers import (
    AnnotationSerializer,
    AuthorSerializer,
    BookDetailSerializer,
    BookListSerializer,
    BookmarkSerializer,
    LibraryEntrySerializer,
    PurchaseSerializer,
    ReadingProgressSerializer,
    RegisterSerializer,
    ReviewSerializer,
    UserSerializer,
)

User = get_user_model()


# ---- Helpers --------------------------------------------------------------

def user_owns_book(user, book) -> bool:
    """Staff implicitly own everything (so admins can preview); others must buy."""
    if not user or not user.is_authenticated:
        return False
    if user.is_staff:
        return True
    return Purchase.objects.filter(user=user, book=book).exists()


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
        return BookDetailSerializer if self.action == "retrieve" else BookListSerializer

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
        purchases = (
            Purchase.objects.filter(user=request.user)
            .select_related("book", "book__author")
        )
        progress_by_book = {
            p.book_id: p
            for p in ReadingProgress.objects.filter(user=request.user)
        }
        entries = [
            {
                "book": p.book,
                "progress": progress_by_book.get(p.book_id),
                "purchased_at": p.purchased_at,
            }
            for p in purchases
        ]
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
            from rest_framework.exceptions import PermissionDenied

            raise PermissionDenied("You can only edit your own review.")
        serializer.save()
