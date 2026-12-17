import os

from django.contrib.auth import get_user_model
from django.contrib.auth.validators import UnicodeUsernameValidator
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Avg
from django.utils.text import slugify
from rest_framework import serializers
from rest_framework.authtoken.models import Token
from rest_framework.validators import UniqueTogetherValidator

from .models import (
    MONEY_DECIMAL_PLACES,
    MONEY_MAX_DIGITS,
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

# Upper bound on one YouTube import request so it can't tie up a worker with
# unbounded network work (audit M3). Lives here because the request serializer
# enforces it; views.py re-exports it.
MAX_YOUTUBE_IMPORT_URLS = 50

# /collections/featured/ and /collections/mine/ are router actions, so a
# collection with one of these slugs could never be reached (ROB-5).
RESERVED_COLLECTION_SLUGS = {"featured", "mine"}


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
    # null when the user never applied to sell; otherwise the application state.
    publisher_status = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id", "username", "email", "is_staff", "is_superuser",
            "email_verified", "publisher_status",
        ]

    def get_email_verified(self, obj) -> bool:
        record = getattr(obj, "email_verification", None)
        return bool(record and record.is_current_for(obj))

    def get_publisher_status(self, obj) -> str | None:
        profile = getattr(obj, "publisher_profile", None)
        return profile.status if profile else None


def normalize_email(value: str) -> str:
    """Lowercase + strip. Addresses are compared case-insensitively so
    ``Alice@x.com`` and ``alice@x.com`` can't become two accounts."""
    return (value or "").strip().lower()


def email_taken(value: str, *, exclude_user=None) -> bool:
    qs = User.objects.filter(email__iexact=value)
    if exclude_user is not None:
        qs = qs.exclude(pk=exclude_user.pk)
    return qs.exists()


RECLAIM_WINDOW_HOURS = 48


def is_reclaimable(user) -> bool:
    """A signup that is still waiting for its code and has gone nowhere.

    True only for a recent (< 48h) account that: is not staff, has no auth token
    (the new flow issues one only after the code is entered, and logout deletes
    it), has never confirmed its address, owns/paid for nothing, and still holds
    an unconsumed signup code. Such an account can't even log in, so a new
    signup may take over its username or email — that frees someone who
    mistyped their address, and stops a stranger squatting an address they can't
    prove they own.

    Deliberately narrow: ``last_login`` is NOT used (token auth never sets it, so
    it is None for nearly every real member), and long-standing accounts are
    never eligible, so this can't be used to take over an existing member.
    """
    from datetime import timedelta

    from django.utils import timezone

    from .models import EmailOTP

    if user.is_staff or user.is_superuser:
        return False
    if user.date_joined < timezone.now() - timedelta(hours=RECLAIM_WINDOW_HOURS):
        return False
    record = getattr(user, "email_verification", None)
    if record and record.is_current_for(user):
        return False
    if (
        user.payments.exists()
        or user.purchases.exists()
        or user.collection_purchases.exists()
        or Token.objects.filter(user=user).exists()
    ):
        return False
    return EmailOTP.objects.filter(
        user=user, purpose=EmailOTP.Purpose.SIGNUP, consumed_at__isnull=True
    ).exists()


def _conflicting_accounts(username: str, email: str):
    from django.db.models import Q

    q = Q(username__iexact=username)
    if email:
        q |= Q(email__iexact=email)
    return list(User.objects.filter(q))


class RegisterSerializer(serializers.ModelSerializer):
    # write_only: never echoed back in responses. Checked against Django's
    # password validators in validate() (needs the username/e-mail too).
    password = serializers.CharField(write_only=True)
    # Required: password reset is email-based, so an account without an
    # address is unrecoverable (audit M3/M6).
    email = serializers.EmailField(required=True)

    class Meta:
        model = User
        fields = ["id", "username", "email", "password"]
        # ModelSerializer would add a UniqueValidator that rejects *any* existing
        # username before validate_username() can allow reclaiming an abandoned
        # signup. Keep Django's character rules; uniqueness is checked below.
        extra_kwargs = {"username": {"validators": [UnicodeUsernameValidator()]}}

    def validate_username(self, value):
        existing = User.objects.filter(username__iexact=value).first()
        if existing is not None and not is_reclaimable(existing):
            raise serializers.ValidationError("That username is already taken.")
        return value

    def validate_email(self, value):
        # One account per address. Without this, two users could share an email
        # and an email-based reset would be ambiguous — an account-takeover
        # primitive (audit M6).
        value = normalize_email(value)
        holders = User.objects.filter(email__iexact=value)
        if any(not is_reclaimable(u) for u in holders):
            raise serializers.ValidationError(
                "An account with that email address already exists."
            )
        return value

    def validate(self, attrs):
        # Run the validators against an unsaved user so
        # UserAttributeSimilarityValidator can compare with username/e-mail
        # (SEC-7); a field-level validator never sees them.
        candidate = User(username=attrs.get("username", ""), email=attrs.get("email", ""))
        try:
            validate_password(attrs["password"], user=candidate)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": exc.messages})
        return attrs

    def create(self, validated_data):
        # create_user hashes the password (never store it in plain text).
        with transaction.atomic():
            # Clear out abandoned signups holding this username/email first
            # (validation already proved every conflict is reclaimable).
            for stale in _conflicting_accounts(
                validated_data["username"], validated_data.get("email", "")
            ):
                if is_reclaimable(stale):
                    stale.delete()
            user = User.objects.create_user(
                username=validated_data["username"],
                email=validated_data.get("email", ""),
                password=validated_data["password"],
            )
        # No token here: the account must confirm its email first, and the token
        # is only handed out by the confirm-code step (views.confirm_signup).
        return user


# ---- Email verification / password reset / password change ----------------

class RequestEmailCodeSerializer(serializers.Serializer):
    """Body for 'send me a code'. Empty for the signup flow (the caller is
    authenticated); the reset flow supplies the address."""

    email = serializers.EmailField(required=False, allow_blank=True)

    def validate_email(self, value):
        return normalize_email(value)


class ConfirmSignupSerializer(serializers.Serializer):
    """Finish signup: the username plus the code emailed at registration."""

    username = serializers.CharField(max_length=150)
    code = serializers.CharField(min_length=4, max_length=12, trim_whitespace=True)


class ResendSignupCodeSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)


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
    # Only approved publishers are ever named in public (a suspended publisher's
    # books are offline anyway, but owners can still see them in their library).
    publisher_name = serializers.SerializerMethodField()
    publisher_slug = serializers.SerializerMethodField()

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
            "publisher_name",
            "publisher_slug",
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

    def _live_publisher(self, obj):
        p = obj.publisher if obj.publisher_id else None
        return p if p is not None and p.is_approved else None

    def get_publisher_name(self, obj) -> str | None:
        p = self._live_publisher(obj)
        return p.display_name if p else None

    def get_publisher_slug(self, obj) -> str | None:
        p = self._live_publisher(obj)
        return p.slug if p else None

    def get_average_rating(self, obj) -> float | None:
        # When serializing many books, the view can pass a precomputed
        # {book_id: avg} map to avoid an aggregate query per book.
        ratings = self.context.get("ratings_by_book")
        if ratings is not None:
            return ratings.get(obj.id)
        # BookViewSet annotates avg_rating, so a detail read needs no query.
        if hasattr(obj, "avg_rating"):
            return round(obj.avg_rating, 1) if obj.avg_rating is not None else None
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
    # 0 = free (granted at checkout); negative prices are meaningless (DATA-3).
    price = serializers.DecimalField(
        max_digits=MONEY_MAX_DIGITS, decimal_places=MONEY_DECIMAL_PLACES, min_value=0
    )

    pdf_file =serializers.FileField(write_only=True, required=False, allow_null=True)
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
            # Author.name isn't unique, so get_or_create could raise
            # MultipleObjectsReturned (ROB-6): reuse the oldest match instead.
            attrs["author"] = (
                Author.objects.filter(name__iexact=name).order_by("id").first()
                or Author.objects.create(name=name)
            )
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
    """Same shape as the list serializer, plus the owner-only video URL.

    Reviews are NOT embedded (PERF-3): the detail page fetches
    /reviews/?book=<id> itself, so the payload stays small.

    NOTE: pdf_file / audio_file URLs are deliberately NOT exposed anywhere.
    Reading happens only through the ownership-checked streaming endpoints.
    """

    # The external video URL, exposed ONLY to owners/staff so the player can
    # point <video> straight at the CDN (avoids redirect quirks in media
    # elements). Empty for non-owners and for uploaded/private video files.
    video_url = serializers.SerializerMethodField()

    class Meta(BookListSerializer.Meta):
        fields = BookListSerializer.Meta.fields + ["video_url"]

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
    # Bounded so a buggy/hostile client can't store 150% or page 0 (DATA-1).
    percent = serializers.FloatField(min_value=0, max_value=100, required=False)
    last_page = serializers.IntegerField(min_value=1, required=False)
    audio_position = serializers.FloatField(min_value=0, required=False)
    video_position = serializers.FloatField(min_value=0, required=False)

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
    """A book the user can read, paired with their progress, for the library view.

    ``source`` says how it got there: "purchase" (bought, incl. ₹0 grants),
    "collection" (in a bundle they bought) or "free" (in an open collection).
    ``purchased_at`` is when that source made it available.
    """

    book = BookListSerializer()
    progress = ReadingProgressSerializer(allow_null=True)
    purchased_at = serializers.DateTimeField()
    source = serializers.CharField()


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
    # Hidden (never read from the request) so the unique (user, book) rule
    # can be validated up front: a second review is a 400, not an
    # IntegrityError 500 (ROB-1).
    user = serializers.HiddenField(default=serializers.CurrentUserDefault())

    class Meta:
        model = Review
        fields = ["id", "book", "user", "username", "rating", "comment", "created_at"]
        read_only_fields = ["created_at", "username"]
        validators = [
            UniqueTogetherValidator(
                queryset=Review.objects.all(),
                fields=["user", "book"],
                message="You've already reviewed this book — edit your existing review instead.",
            )
        ]

    def validate_rating(self, value):
        if not 1 <= value <= 5:
            raise serializers.ValidationError("Rating must be between 1 and 5.")
        return value


# ---- Authors (unchanged shape) --------------------------------------------

class AuthorSerializer(serializers.ModelSerializer):
    # A method field so the books come from the view's prefetch (published
    # only for non-staff — SEC-2) and share its bulk ratings/ownership context
    # (no per-book queries — PERF-2).
    books = serializers.SerializerMethodField()

    class Meta:
        model = Author
        fields = ["id", "name", "bio", "books"]

    def get_books(self, obj):
        return BookListSerializer(obj.books.all(), many=True, context=self.context).data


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


class _BookIdListField(serializers.ListField):
    """book_ids that also works from a multipart form: the admin form sends a
    single empty ``book_ids`` value to mean "no books" (UX-5)."""

    def to_internal_value(self, data):
        if isinstance(data, list) and data == [""]:
            return []
        return super().to_internal_value(data)


class CollectionWriteSerializer(serializers.ModelSerializer):
    """Admin create/update, including the ordered set of books via book_ids."""

    book_ids = _BookIdListField(
        child=serializers.IntegerField(), write_only=True, required=False
    )
    # 0 = not sold as a bundle; negative prices are meaningless (DATA-3).
    price = serializers.DecimalField(
        max_digits=MONEY_MAX_DIGITS,
        decimal_places=MONEY_DECIMAL_PLACES,
        min_value=0,
        required=False,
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

    def validate_slug(self, value):
        if value and value.lower() in RESERVED_COLLECTION_SLUGS:
            raise serializers.ValidationError(
                f"'{value}' is reserved — choose a different slug."
            )
        return value

    def validate_book_ids(self, value):
        # De-duplicate (keeping the first position) — a repeated id would
        # violate CollectionItem's unique (collection, book) (ROB-4).
        ordered = list(dict.fromkeys(value))
        known = set(Book.objects.filter(id__in=ordered).values_list("id", flat=True))
        unknown = [bid for bid in ordered if bid not in known]
        if unknown:
            raise serializers.ValidationError(
                f"Unknown book id(s): {', '.join(str(b) for b in unknown)}."
            )
        return ordered

    def validate(self, attrs):
        # A blank slug is generated from the title on save; steer a title like
        # "Featured" away from a reserved slug (ROB-5).
        if not attrs.get("slug") and (self.instance is None or "slug" in attrs):
            base = slugify(attrs.get("title") or getattr(self.instance, "title", ""))
            if base in RESERVED_COLLECTION_SLUGS:
                slug, n = f"{base}-collection", 2
                while Collection.objects.exclude(
                    pk=getattr(self.instance, "pk", None)
                ).filter(slug=slug).exists():
                    slug = f"{base}-collection-{n}"
                    n += 1
                attrs["slug"] = slug
        return attrs

    def _set_books(self, collection, book_ids):
        # Ids are validated and de-duplicated in validate_book_ids; keep order.
        collection.items.all().delete()
        CollectionItem.objects.bulk_create(
            [
                CollectionItem(collection=collection, book_id=bid, position=i)
                for i, bid in enumerate(book_ids)
            ]
        )

    def create(self, validated_data):
        book_ids = validated_data.pop("book_ids", [])
        # Atomic: a failure while writing items must not leave a half-built
        # collection behind.
        with transaction.atomic():
            collection = super().create(validated_data)
            self._set_books(collection, book_ids)
        return collection

    def update(self, instance, validated_data):
        book_ids = validated_data.pop("book_ids", None)
        # Atomic: never leave the collection emptied by a failed re-write of
        # its items (ROB-4).
        with transaction.atomic():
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
    # Lets the Orders screen link an unfinished payment back to its checkout.
    collection_slug = serializers.SlugField(
        source="collection.slug", read_only=True, default=None
    )

    class Meta:
        model = Payment
        fields = [
            "id",
            "kind",
            "description",
            "book",
            "collection",
            "collection_slug",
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
    email_verified = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "email",
            "email_verified",
            "is_staff",
            "is_active",
            "is_superuser",
            "date_joined",
            "last_login",
            "purchase_count",
        ]
        # username is read-only: renaming accounts from the console would
        # bypass the case-insensitive uniqueness check done at signup.
        read_only_fields = [
            "username",
            "date_joined",
            "last_login",
            "is_superuser",
            "purchase_count",
        ]

    def get_email_verified(self, obj) -> bool:
        record = getattr(obj, "email_verification", None)
        return bool(record and record.is_current_for(obj))

    def validate_email(self, value):
        # Same one-account-per-address rule as registration (audit M6) — an admin
        # edit mustn't be able to create the duplicate that signup rejects.
        value = normalize_email(value)
        if value and email_taken(value, exclude_user=self.instance):
            raise serializers.ValidationError(
                "Another account already uses that email address."
            )
        return value


# ---- Request bodies (validated before any work) ---------------------------

class CheckoutRequestSerializer(serializers.Serializer):
    """POST /payments/checkout/ body. Validating first turns junk like
    ``book_id="abc"`` into a 400 instead of a 500 (ROB-3)."""

    item_type = serializers.ChoiceField(choices=["book", "collection"])
    book_id = serializers.IntegerField(required=False)
    collection_slug = serializers.SlugField(required=False)

    def validate(self, attrs):
        if attrs["item_type"] == "book" and attrs.get("book_id") is None:
            raise serializers.ValidationError({"book_id": "This field is required."})
        if attrs["item_type"] == "collection" and not attrs.get("collection_slug"):
            raise serializers.ValidationError({"collection_slug": "This field is required."})
        return attrs


class YouTubeImportRequestSerializer(serializers.Serializer):
    """POST /admin/import-youtube/ body, validated before any network call so
    a bad price can't reach Book(price=...) (ROB-7)."""

    urls = serializers.ListField(
        child=serializers.CharField(allow_blank=True),
        allow_empty=False,
        max_length=MAX_YOUTUBE_IMPORT_URLS,
    )
    price = serializers.DecimalField(
        max_digits=MONEY_MAX_DIGITS,
        decimal_places=MONEY_DECIMAL_PLACES,
        min_value=0,
        default=0,
    )
    is_published = serializers.BooleanField(default=True)
