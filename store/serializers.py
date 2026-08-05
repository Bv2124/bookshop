import os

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
    Collection,
    CollectionItem,
    CollectionPurchase,
    Payment,
    Purchase,
    ReadingProgress,
    Review,
)

User = get_user_model()


# ---- Upload validation ----------------------------------------------------
# Per-kind ceilings + type allowlists so a huge or wrong-type upload can't fill
# the disk or be re-served (security review D18). Used by the write serializers.
_MAX_UPLOAD_MB = {"image": 10, "pdf": 50, "audio": 100, "video": 500}
_ALLOWED_EXTS = {
    "image": {".jpg", ".jpeg", ".png", ".webp", ".gif"},
    "pdf": {".pdf"},
    "audio": {".mp3", ".wav", ".m4a", ".ogg", ".aac"},
    "video": {".mp4", ".webm", ".mov", ".m4v"},
}


def _validate_upload(value, kind):
    if not value:
        return value
    ext = os.path.splitext(getattr(value, "name", ""))[1].lower()
    if ext not in _ALLOWED_EXTS[kind]:
        raise serializers.ValidationError(
            f"Unsupported file type '{ext or '?'}'. "
            f"Allowed: {', '.join(sorted(_ALLOWED_EXTS[kind]))}."
        )
    if getattr(value, "size", 0) > _MAX_UPLOAD_MB[kind] * 1024 * 1024:
        raise serializers.ValidationError(f"File too large (max {_MAX_UPLOAD_MB[kind]} MB).")
    return value


# ---- Auth -----------------------------------------------------------------

class UserSerializer(serializers.ModelSerializer):
    """Public view of the logged-in user (returned by /auth/me/ and on login)."""

    is_staff = serializers.BooleanField(read_only=True)
    is_superuser = serializers.BooleanField(read_only=True)
    # Whether the CURRENT email address has been confirmed by code. Lets the UI
    # nudge unverified users without the server refusing them anything.
    email_verified = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "username", "email", "is_staff", "is_superuser", "email_verified"]

    def get_email_verified(self, obj) -> bool:
        record = getattr(obj, "email_verification", None)
        return bool(record and record.is_current_for(obj))


def normalize_email(value: str) -> str:
    """Lowercase + strip. Addresses are compared case-insensitively so
    ``Alice@x.com`` and ``alice@x.com`` can't become two accounts."""
    return (value or "").strip().lower()


def email_taken(value: str, *, exclude_user=None) -> bool:
    qs = User.objects.filter(email__iexact=value)
    if exclude_user is not None:
        qs = qs.exclude(pk=exclude_user.pk)
    return qs.exists()


class RegisterSerializer(serializers.ModelSerializer):
    # write_only: never echoed back in responses. Validated against Django's
    # configured password validators (min length, not-too-common, etc.).
    password = serializers.CharField(write_only=True, validators=[validate_password])
    # Required now: password reset is email-based, so an account without an
    # address is unrecoverable (audit M3/M6).
    email = serializers.EmailField(required=True)

    class Meta:
        model = User
        fields = ["id", "username", "email", "password"]

    def validate_username(self, value):
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("That username is already taken.")
        return value

    def validate_email(self, value):
        # One account per address. Without this, two users could share an email
        # and an email-based reset would be ambiguous — an account-takeover
        # primitive (audit M6).
        value = normalize_email(value)
        if email_taken(value):
            raise serializers.ValidationError(
                "An account with that email address already exists."
            )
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


# ---- Email verification / password reset / password change ----------------

class RequestEmailCodeSerializer(serializers.Serializer):
    """Body for 'send me a code'. Empty for the signup flow (the caller is
    authenticated); the reset flow supplies the address."""

    email = serializers.EmailField(required=False, allow_blank=True)

    def validate_email(self, value):
        return normalize_email(value)


class VerifyEmailSerializer(serializers.Serializer):
    code = serializers.CharField(min_length=4, max_length=12, trim_whitespace=True)


class PasswordResetConfirmSerializer(serializers.Serializer):
    """Complete a reset: address + emailed code + the new password."""

    email = serializers.EmailField()
    code = serializers.CharField(min_length=4, max_length=12, trim_whitespace=True)
    new_password = serializers.CharField(write_only=True, validators=[validate_password])

    def validate_email(self, value):
        return normalize_email(value)


class PasswordChangeSerializer(serializers.Serializer):
    """Change your own password while signed in. Requires the current password so
    a stolen *token* alone can't lock the real owner out."""

    current_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, validators=[validate_password])

    def validate_current_password(self, value):
        user = self.context["request"].user
        if not user.check_password(value):
            raise serializers.ValidationError("That's not your current password.")
        return value

    def validate(self, attrs):
        if attrs["current_password"] == attrs["new_password"]:
            raise serializers.ValidationError(
                {"new_password": "Choose a password you haven't used here before."}
            )
        return attrs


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
        # When serializing many books, the view can pass a precomputed
        # {book_id: avg} map to avoid an aggregate query per book.
        ratings = self.context.get("ratings_by_book")
        if ratings is not None:
            return ratings.get(obj.id)
        agg = obj.reviews.aggregate(avg=Avg("rating"))
        return round(agg["avg"], 1) if agg["avg"] is not None else None

    def get_is_owned(self, obj) -> bool:
        """True when the user can read the book — bought directly, via a
        purchased collection, or it's in a free (open) collection."""
        # When serializing many books, the view can pass a precomputed set of
        # readable book ids to avoid the per-book ownership queries.
        owned = self.context.get("owned_book_ids")
        if owned is not None:
            return obj.id in owned

        from .access import user_can_read

        request = self.context.get("request")
        user = getattr(request, "user", None)
        return user_can_read(user, obj)


class BookWriteSerializer(serializers.ModelSerializer):
    """Used by admins to create/update books, including media uploads.

    The protected file fields are write_only: they accept uploads but are never
    serialized back (their storage has no public URL, and we never expose paid
    file paths anyway — reading happens through the streaming endpoints).
    """

    # Admins can pick an existing author by id OR just type a name; an unknown
    # name auto-creates the author. One of the two must be present on create.
    author = serializers.PrimaryKeyRelatedField(
        queryset=Author.objects.all(), required=False
    )
    author_name = serializers.CharField(write_only=True, required=False, allow_blank=True)

    pdf_file = serializers.FileField(write_only=True, required=False, allow_null=True)
    audio_file = serializers.FileField(write_only=True, required=False, allow_null=True)
    video_file = serializers.FileField(write_only=True, required=False, allow_null=True)

    class Meta:
        model = Book
        fields = [
            "id",
            "title",
            "author",
            "author_name",
            "price",
            "published",
            "in_stock",
            "description",
            "cover_image",
            "pdf_file",
            "audio_file",
            "video_file",
            "video_url",
            "audio_duration",
            "video_duration",
            "page_count",
            "is_published",
        ]

    def validate(self, attrs):
        # Resolve author-by-name into a real Author (creating it if needed).
        name = (attrs.pop("author_name", "") or "").strip()
        if name and not attrs.get("author"):
            attrs["author"], _ = Author.objects.get_or_create(name=name)
        # An author is mandatory only when creating.
        if self.instance is None and not attrs.get("author"):
            raise serializers.ValidationError(
                {"author": "Choose an author or type an author name."}
            )
        return attrs

    def validate_cover_image(self, v):
        return _validate_upload(v, "image")

    def validate_pdf_file(self, v):
        return _validate_upload(v, "pdf")

    def validate_audio_file(self, v):
        return _validate_upload(v, "audio")

    def validate_video_file(self, v):
        return _validate_upload(v, "video")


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


# ---- Collections ----------------------------------------------------------

class CollectionListSerializer(serializers.ModelSerializer):
    """Card-level view of a collection for listings and the home brochure."""

    book_count = serializers.SerializerMethodField()
    preview_covers = serializers.SerializerMethodField()
    is_owned = serializers.SerializerMethodField()
    # Per-user reading roll-up. Only populated when the view asks for it
    # (context["include_progress"]); null everywhere else.
    my_progress = serializers.SerializerMethodField()

    class Meta:
        model = Collection
        fields = [
            "id",
            "title",
            "slug",
            "description",
            "tagline",
            "price",
            "is_open",
            "is_published",
            "is_featured",
            "cover_image",
            "promo_image",
            "promo_video_url",
            "promo_audio",
            "book_count",
            "preview_covers",
            "is_owned",
            "my_progress",
            "created_at",
        ]

    def get_book_count(self, obj) -> int:
        # len() of the prefetched items avoids an extra COUNT query when the
        # queryset used prefetch_related("items"...).
        return len(obj.items.all())

    def get_my_progress(self, obj):
        """{total, started, finished, percent} for the requesting user, or None
        when the view didn't request it (public/featured listings)."""
        if not self.context.get("include_progress"):
            return None
        progress = self.context.get("progress_by_book", {})
        percents = [float(progress.get(item.book_id, 0)) for item in obj.items.all()]
        total = len(percents)
        if total == 0:
            return {"total": 0, "started": 0, "finished": 0, "percent": 0}
        return {
            "total": total,
            "started": sum(1 for p in percents if p > 0),
            "finished": sum(1 for p in percents if p >= 100),
            "percent": round(sum(percents) / total, 1),
        }

    def get_preview_covers(self, obj) -> list:
        request = self.context.get("request")
        covers = []
        # Iterate the prefetched items (no per-row query); stop after 5 covers.
        for item in obj.items.all():
            img = item.book.cover_image
            if img:
                url = img.url
                covers.append(request.build_absolute_uri(url) if request else url)
                if len(covers) >= 5:
                    break
        return covers

    def get_is_owned(self, obj) -> bool:
        """Owned = free (open) OR purchased the bundle OR staff."""
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not user or not user.is_authenticated:
            return False
        if user.is_staff or obj.is_open:
            return True
        # The view passes the user's purchased collection ids once (avoids an
        # ownership query per collection in listings); fall back to a query.
        owned_ids = self.context.get("owned_collection_ids")
        if owned_ids is not None:
            return obj.id in owned_ids
        return CollectionPurchase.objects.filter(user=user, collection=obj).exists()


class CollectionDetailSerializer(CollectionListSerializer):
    """Adds the ordered list of books for the collection page."""

    books = serializers.SerializerMethodField()

    class Meta(CollectionListSerializer.Meta):
        fields = CollectionListSerializer.Meta.fields + ["books"]

    def get_books(self, obj):
        # Reuse the prefetched, ordered items (the retrieve queryset prefetches
        # items__book__author) instead of issuing a second query.
        books = [item.book for item in obj.items.all()]
        book_ids = [b.id for b in books]

        # Resolve ratings and ownership for all books in bulk (a few queries
        # total) rather than per book inside BookListSerializer.
        ratings = {
            row["book_id"]: round(row["avg"], 1)
            for row in Review.objects.filter(book_id__in=book_ids)
            .values("book_id")
            .annotate(avg=Avg("rating"))
        }
        request = self.context.get("request")
        user = getattr(request, "user", None)
        from .access import owned_book_ids

        ctx = dict(self.context)
        ctx["ratings_by_book"] = ratings
        ctx["owned_book_ids"] = owned_book_ids(user, book_ids)
        return BookListSerializer(books, many=True, context=ctx).data


class CollectionWriteSerializer(serializers.ModelSerializer):
    """Admin create/update, including the ordered set of books via book_ids."""

    book_ids = serializers.ListField(
        child=serializers.IntegerField(), write_only=True, required=False
    )

    class Meta:
        model = Collection
        fields = [
            "id",
            "title",
            "slug",
            "description",
            "tagline",
            "price",
            "is_open",
            "is_published",
            "is_featured",
            "cover_image",
            "promo_image",
            "promo_video_url",
            "promo_audio",
            "book_ids",
        ]
        # slug is auto-generated from the title when left blank.
        extra_kwargs = {"slug": {"required": False}}

    def validate_cover_image(self, v):
        return _validate_upload(v, "image")

    def validate_promo_image(self, v):
        return _validate_upload(v, "image")

    def validate_promo_audio(self, v):
        return _validate_upload(v, "audio")

    def _set_books(self, collection, book_ids):
        # Preserve the given order, silently dropping ids that don't exist.
        valid = set(
            Book.objects.filter(id__in=book_ids).values_list("id", flat=True)
        )
        ordered = [bid for bid in book_ids if bid in valid]
        collection.items.all().delete()
        CollectionItem.objects.bulk_create(
            [
                CollectionItem(collection=collection, book_id=bid, position=i)
                for i, bid in enumerate(ordered)
            ]
        )

    def create(self, validated_data):
        book_ids = validated_data.pop("book_ids", [])
        collection = super().create(validated_data)
        self._set_books(collection, book_ids)
        return collection

    def update(self, instance, validated_data):
        book_ids = validated_data.pop("book_ids", None)
        collection = super().update(instance, validated_data)
        if book_ids is not None:
            self._set_books(collection, book_ids)
        return collection


class CollectionPurchaseSerializer(serializers.ModelSerializer):
    collection_title = serializers.CharField(source="collection.title", read_only=True)

    class Meta:
        model = CollectionPurchase
        fields = ["id", "collection", "collection_title", "price_paid", "purchased_at"]
        read_only_fields = ["price_paid", "purchased_at"]


class PaymentSerializer(serializers.ModelSerializer):
    """Read-only view of a payment, returned by the checkout/verify endpoints
    and listed in the user's order history. Secrets (key secret, signature) are
    never exposed; ``description`` is the friendly line-item label."""

    description = serializers.CharField(read_only=True)

    class Meta:
        model = Payment
        fields = [
            "id",
            "kind",
            "description",
            "book",
            "collection",
            "amount",
            "currency",
            "gateway",
            "gateway_order_id",
            "gateway_payment_id",
            "status",
            "created_at",
        ]
        read_only_fields = fields


# ---- Admin: user management -----------------------------------------------

class AdminUserSerializer(serializers.ModelSerializer):
    """Full user view for the admin console. ``purchase_count`` is annotated on
    the queryset in the viewset."""

    purchase_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "email",
            "is_staff",
            "is_active",
            "is_superuser",
            "date_joined",
            "last_login",
            "purchase_count",
        ]
        read_only_fields = [
            "date_joined",
            "last_login",
            "is_superuser",
            "purchase_count",
        ]

    def validate_email(self, value):
        # Same one-account-per-address rule as registration (audit M6) — an admin
        # edit mustn't be able to create the duplicate that signup rejects.
        value = normalize_email(value)
        if value and email_taken(value, exclude_user=self.instance):
            raise serializers.ValidationError(
                "Another account already uses that email address."
            )
        return value
