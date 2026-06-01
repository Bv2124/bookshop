from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.db.models import Avg
from rest_framework import serializers
from rest_framework.authtoken.models import Token

from .models import (
    Annotation,
    Author,
    Book,
    Bookmark,
    Purchase,
    ReadingProgress,
    Review,
)

User = get_user_model()


# ---- Auth -----------------------------------------------------------------

class UserSerializer(serializers.ModelSerializer):
    """Public view of the logged-in user (returned by /auth/me/ and on login)."""

    is_staff = serializers.BooleanField(read_only=True)

    class Meta:
        model = User
        fields = ["id", "username", "email", "is_staff"]


class RegisterSerializer(serializers.ModelSerializer):
    # write_only: never echoed back in responses. Validated against Django's
    # configured password validators (min length, not-too-common, etc.).
    password = serializers.CharField(write_only=True, validators=[validate_password])

    class Meta:
        model = User
        fields = ["id", "username", "email", "password"]

    def validate_username(self, value):
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("That username is already taken.")
        return value

    def create(self, validated_data):
        # create_user hashes the password (never store it in plain text).
        user = User.objects.create_user(
            username=validated_data["username"],
            email=validated_data.get("email", ""),
            password=validated_data["password"],
        )
        # Issue the auth token immediately so the client can log in on signup.
        Token.objects.get_or_create(user=user)
        return user


# ---- Catalogue ------------------------------------------------------------

class BookListSerializer(serializers.ModelSerializer):
    author_name = serializers.CharField(source="author.name", read_only=True)
    cover_image = serializers.ImageField(read_only=True)
    has_pdf = serializers.BooleanField(read_only=True)
    has_audio = serializers.BooleanField(read_only=True)
    has_video = serializers.BooleanField(read_only=True)
    average_rating = serializers.SerializerMethodField()
    # True when the requesting user already owns the book (drives Buy vs Read).
    is_owned = serializers.SerializerMethodField()

    class Meta:
        model = Book
        fields = [
            "id",
            "title",
            "price",
            "published",
            "in_stock",
            "author",
            "author_name",
            "description",
            "cover_image",
            "has_pdf",
            "has_audio",
            "has_video",
            "audio_duration",
            "video_duration",
            "page_count",
            "is_published",
            "average_rating",
            "is_owned",
        ]

    def get_average_rating(self, obj) -> float | None:
        agg = obj.reviews.aggregate(avg=Avg("rating"))
        return round(agg["avg"], 1) if agg["avg"] is not None else None

    def get_is_owned(self, obj) -> bool:
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return False
        return Purchase.objects.filter(user=request.user, book=obj).exists()


class BookDetailSerializer(BookListSerializer):
    """Same shape as the list serializer, plus the reviews for the detail page.

    NOTE: pdf_file / audio_file URLs are deliberately NOT exposed anywhere.
    Reading happens only through the ownership-checked streaming endpoints.
    """

    reviews = serializers.SerializerMethodField()
    # The external video URL, exposed ONLY to owners/staff so the player can
    # point <video> straight at the CDN (avoids redirect quirks in media
    # elements). Empty for non-owners and for uploaded/private video files.
    video_url = serializers.SerializerMethodField()

    class Meta(BookListSerializer.Meta):
        fields = BookListSerializer.Meta.fields + ["reviews", "video_url"]

    def get_reviews(self, obj):
        return ReviewSerializer(obj.reviews.all(), many=True).data

    def get_video_url(self, obj) -> str:
        if not obj.video_url:
            return ""
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if user and user.is_authenticated and (user.is_staff or self.get_is_owned(obj)):
            return obj.video_url
        return ""


# ---- Commerce -------------------------------------------------------------

class PurchaseSerializer(serializers.ModelSerializer):
    book_title = serializers.CharField(source="book.title", read_only=True)

    class Meta:
        model = Purchase
        fields = ["id", "book", "book_title", "price_paid", "purchased_at"]
        read_only_fields = ["price_paid", "purchased_at"]


class ReadingProgressSerializer(serializers.ModelSerializer):
    class Meta:
        model = ReadingProgress
        fields = [
            "last_page",
            "audio_position",
            "video_position",
            "percent",
            "updated_at",
        ]
        read_only_fields = ["updated_at"]


class LibraryEntrySerializer(serializers.Serializer):
    """A book the user owns, paired with their progress, for the library view."""

    book = BookListSerializer()
    progress = ReadingProgressSerializer(allow_null=True)
    purchased_at = serializers.DateTimeField()


# ---- Reading aids ---------------------------------------------------------

class BookmarkSerializer(serializers.ModelSerializer):
    class Meta:
        model = Bookmark
        fields = ["id", "book", "page", "label", "created_at"]
        read_only_fields = ["created_at"]


class AnnotationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Annotation
        fields = ["id", "book", "page", "quoted_text", "note", "color", "created_at"]
        read_only_fields = ["created_at"]


class ReviewSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source="user.username", read_only=True)

    class Meta:
        model = Review
        fields = ["id", "book", "username", "rating", "comment", "created_at"]
        read_only_fields = ["created_at", "username"]

    def validate_rating(self, value):
        if not 1 <= value <= 5:
            raise serializers.ValidationError("Rating must be between 1 and 5.")
        return value


# ---- Authors (unchanged shape) --------------------------------------------

class AuthorSerializer(serializers.ModelSerializer):
    books = BookListSerializer(many=True, read_only=True)

    class Meta:
        model = Author
        fields = ["id", "name", "bio", "books"]
