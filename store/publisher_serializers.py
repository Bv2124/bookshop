"""Serializers for the publisher marketplace (self-service, admin and public)."""
from __future__ import annotations

from urllib.parse import urlsplit

from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import serializers

from .models import (
    MONEY_DECIMAL_PLACES,
    MONEY_MAX_DIGITS,
    Author,
    Book,
    Category,
    EarningEntry,
    Payout,
    Publisher,
)
from .serializers import SafeImageField, _validate_upload

User = get_user_model()


def _http_url(value: str) -> str:
    # The streaming endpoint 302s buyers to this address, so only web links.
    if value and not value.lower().startswith(("http://", "https://")):
        raise serializers.ValidationError("Enter a link starting with http:// or https://.")
    return value


def _video_host_url(value: str) -> str:
    """A publisher's external video must be https and on an allow-listed host
    (``settings.VIDEO_URL_ALLOWED_HOSTS``): every buyer is redirected there, so an
    arbitrary host would turn the stream endpoint into an open redirect. Admin
    uploads (store/serializers.py) are deliberately not restricted."""
    if not value:
        return value
    parts = urlsplit(value.strip())
    if parts.scheme.lower() != "https":
        raise serializers.ValidationError("Video links must start with https://.")
    host = (parts.hostname or "").lower()
    allowed = [h.lower() for h in getattr(settings, "VIDEO_URL_ALLOWED_HOSTS", [])]
    if host not in allowed:
        raise serializers.ValidationError(
            "Video links must be hosted on YouTube or Vimeo "
            "(for example https://www.youtube.com/watch?v=... or https://vimeo.com/...)."
        )
    return value


# ---------------------------------------------------------------------------
# Publisher profile
# ---------------------------------------------------------------------------

class PublisherProfileSerializer(serializers.ModelSerializer):
    """The publisher's own view of their profile (includes private payout info)."""

    commission_percent = serializers.DecimalField(
        max_digits=5, decimal_places=2, read_only=True
    )
    logo = SafeImageField(required=False, allow_null=True)

    class Meta:
        model = Publisher
        fields = [
            "id", "display_name", "slug", "bio", "website", "logo", "status",
            "status_note", "commission_percent", "payout_method", "payout_details",
            "created_at", "approved_at",
        ]
        read_only_fields = [
            "id", "slug", "status", "status_note", "created_at", "approved_at",
        ]
        extra_kwargs = {"website": {"required": False}, "bio": {"required": False}}

    def validate_display_name(self, v):
        v = (v or "").strip()
        if len(v) < 2:
            raise serializers.ValidationError("Enter the name readers will see (2+ characters).")
        return v

    def validate_website(self, v):
        return _http_url(v)

    def validate_logo(self, v):
        return _validate_upload(v, "image") if v else v

    def validate(self, attrs):
        method = attrs.get("payout_method", getattr(self.instance, "payout_method", ""))
        details = attrs.get("payout_details", getattr(self.instance, "payout_details", ""))
        if method and not (details or "").strip():
            raise serializers.ValidationError(
                {"payout_details": "Enter your UPI id or bank details so we can pay you."}
            )
        return attrs


class PublisherApplySerializer(PublisherProfileSerializer):
    accept_terms = serializers.BooleanField(write_only=True)

    class Meta(PublisherProfileSerializer.Meta):
        fields = PublisherProfileSerializer.Meta.fields + ["accept_terms"]

    def validate_accept_terms(self, v):
        if not v:
            raise serializers.ValidationError("You must accept the publisher terms.")
        return v

    def validate(self, attrs):
        attrs = super().validate(attrs)
        attrs.pop("accept_terms", None)
        user = self.context["request"].user
        existing = getattr(user, "publisher_profile", None)
        if existing is not None and existing.status != Publisher.Status.REJECTED:
            raise serializers.ValidationError("You have already applied to sell on Vaasi.")
        self._existing = existing
        return attrs

    def create(self, validated_data):
        user = self.context["request"].user
        existing = getattr(self, "_existing", None)
        if existing is not None:  # a rejected applicant trying again
            for key, value in validated_data.items():
                setattr(existing, key, value)
            existing.status = Publisher.Status.PENDING
            existing.status_note = ""
            existing.save()
            return existing
        return Publisher.objects.create(user=user, **validated_data)


# ---------------------------------------------------------------------------
# Publisher's books
# ---------------------------------------------------------------------------

# Changing any of these on a live book sends it back through review: the price
# and the content are exactly what a buyer relies on.
REVIEW_TRIGGER_FIELDS = (
    "price", "pdf_file", "audio_file", "video_file", "video_url",
)


class PublisherBookSerializer(serializers.ModelSerializer):
    author = serializers.IntegerField(source="author_id", read_only=True)
    author_name = serializers.CharField(
        max_length=200, required=False, allow_blank=False
    )
    price = serializers.DecimalField(
        max_digits=MONEY_MAX_DIGITS, decimal_places=MONEY_DECIMAL_PLACES, min_value=0
    )
    published = serializers.DateField(required=False)
    cover_image = SafeImageField(required=False, allow_null=True)
    pdf_file = serializers.FileField(write_only=True, required=False, allow_null=True)
    audio_file = serializers.FileField(write_only=True, required=False, allow_null=True)
    video_file = serializers.FileField(write_only=True, required=False, allow_null=True)
    has_pdf = serializers.BooleanField(read_only=True)
    has_audio = serializers.BooleanField(read_only=True)
    has_video = serializers.BooleanField(read_only=True)
    sales_count = serializers.IntegerField(read_only=True, default=0)
    # Optional shelf (id from GET /api/categories/); null clears it.
    category = serializers.PrimaryKeyRelatedField(
        queryset=Category.objects.all(), required=False, allow_null=True
    )
    # Opening pages anyone may read free (0 = off; never the whole book).
    sample_pages = serializers.IntegerField(required=False, min_value=0, max_value=50)
    sample_start_page = serializers.IntegerField(required=False, min_value=1, max_value=100000)

    class Meta:
        model = Book
        fields = [
            "id", "title", "author", "author_name", "category", "sample_pages",
            "sample_start_page", "price", "published",
            "description", "cover_image", "pdf_file", "audio_file", "video_file",
            "video_url", "has_pdf", "has_audio", "has_video", "page_count",
            "audio_duration", "video_duration", "in_stock", "is_published",
            "review_status", "review_note", "sales_count", "created_at",
        ]
        # The publisher can never flip moderation or visibility themselves.
        read_only_fields = ["id", "is_published", "review_status", "review_note", "created_at"]

    def validate_title(self, v):
        v = (v or "").strip()
        if not v:
            raise serializers.ValidationError("A title is required.")
        return v

    def validate_video_url(self, v):
        return _video_host_url(_http_url(v))

    def validate_cover_image(self, v):
        return _validate_upload(v, "image") if v else v

    def validate_pdf_file(self, v):
        return _validate_upload(v, "pdf") if v else v

    def validate_audio_file(self, v):
        return _validate_upload(v, "audio") if v else v

    def validate_video_file(self, v):
        return _validate_upload(v, "video") if v else v

    def validate(self, attrs):
        if self.instance is None and not (attrs.get("author_name") or "").strip():
            raise serializers.ValidationError({"author_name": "Enter the author's name."})
        return attrs

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["author_name"] = instance.author.name
        if "sales_count" not in instance.__dict__:
            data["sales_count"] = instance.earning_entries.filter(
                kind=EarningEntry.Kind.SALE
            ).count()
        return data

    @staticmethod
    def _author_for(name: str) -> Author:
        name = name.strip()
        # Author.name isn't unique: reuse the oldest match rather than clutter.
        return (
            Author.objects.filter(name__iexact=name).order_by("id").first()
            or Author.objects.create(name=name)
        )

    def create(self, validated_data):
        name = validated_data.pop("author_name")
        validated_data.setdefault("published", timezone.localdate())
        book = Book.objects.create(
            publisher=self.context["publisher"],
            author=self._author_for(name),
            review_status=Book.ReviewStatus.DRAFT,
            is_published=False,
            **validated_data,
        )
        # No cover uploaded: use the real published cover or a generated one now.
        from store.covers import ensure_cover
        ensure_cover(book)
        return book

    def update(self, instance, validated_data):
        name = validated_data.pop("author_name", None)
        if name and name.strip().lower() != instance.author.name.lower():
            instance.author = self._author_for(name)

        changed = []
        for field in REVIEW_TRIGGER_FIELDS:
            if field not in validated_data:
                continue
            new, old = validated_data[field], getattr(instance, field)
            if field in ("pdf_file", "audio_file", "video_file"):
                if new:  # a new upload (clearing is not a content change here)
                    changed.append(field)
            elif new != old:
                changed.append(field)

        for key, value in validated_data.items():
            if key in ("pdf_file", "audio_file", "video_file") and not value:
                continue  # an empty multipart field must not wipe the file
            setattr(instance, key, value)

        if changed and instance.review_status == Book.ReviewStatus.APPROVED:
            instance.review_status = Book.ReviewStatus.PENDING
            instance.review_note = ""
            instance.is_published = False
        instance.save()
        return instance


# ---------------------------------------------------------------------------
# Ledger
# ---------------------------------------------------------------------------

class EarningEntrySerializer(serializers.ModelSerializer):
    paid = serializers.SerializerMethodField()

    class Meta:
        model = EarningEntry
        fields = [
            "id", "kind", "book_title", "gross", "commission_percent",
            "commission", "net", "paid", "payout_id", "created_at",
        ]

    def get_paid(self, obj) -> bool:
        return obj.payout_id is not None


class PayoutSerializer(serializers.ModelSerializer):
    entry_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Payout
        fields = ["id", "amount", "reference", "note", "created_at", "entry_count"]


class PayoutCreateSerializer(serializers.Serializer):
    reference = serializers.CharField(max_length=120)
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")


# ---------------------------------------------------------------------------
# Public
# ---------------------------------------------------------------------------

class PublicPublisherSerializer(serializers.ModelSerializer):
    book_count = serializers.IntegerField(source="book_count_n", read_only=True)

    class Meta:
        model = Publisher
        fields = ["id", "display_name", "slug", "bio", "logo", "book_count"]


class PublicPublisherDetailSerializer(PublicPublisherSerializer):
    class Meta(PublicPublisherSerializer.Meta):
        fields = PublicPublisherSerializer.Meta.fields + ["website"]


# ---------------------------------------------------------------------------
# Admin
# ---------------------------------------------------------------------------

class _PublisherUserSerializer(serializers.ModelSerializer):
    email_verified = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "username", "email", "email_verified"]

    def get_email_verified(self, obj) -> bool:
        record = getattr(obj, "email_verification", None)
        return bool(record and record.is_current_for(obj))


class AdminPublisherSerializer(serializers.ModelSerializer):
    """List row. Expects the queryset to come from ``annotate_publishers``."""

    user = _PublisherUserSerializer(read_only=True)
    commission_percent = serializers.DecimalField(max_digits=5, decimal_places=2, read_only=True)
    book_count = serializers.IntegerField(source="book_count_n", read_only=True)
    pending_books = serializers.IntegerField(source="pending_books_n", read_only=True)
    balance = serializers.DecimalField(source="balance_amt", max_digits=14, decimal_places=2, read_only=True)
    lifetime_net = serializers.DecimalField(source="lifetime_amt", max_digits=14, decimal_places=2, read_only=True)

    class Meta:
        model = Publisher
        fields = [
            "id", "user", "display_name", "slug", "status", "commission_percent",
            "book_count", "pending_books", "balance", "lifetime_net", "created_at",
        ]


class AdminPublisherDetailSerializer(AdminPublisherSerializer):
    paid_out = serializers.SerializerMethodField()
    default_commission_percent = serializers.SerializerMethodField()

    class Meta(AdminPublisherSerializer.Meta):
        fields = AdminPublisherSerializer.Meta.fields + [
            "bio", "website", "logo", "status_note", "admin_note", "payout_method",
            "payout_details", "paid_out", "commission_override",
            "default_commission_percent", "approved_at",
        ]
        read_only_fields = [f for f in fields if f not in ("admin_note", "commission_override")]

    def get_paid_out(self, obj) -> str:
        from . import publishing

        return str(publishing.paid_out(obj))

    def get_default_commission_percent(self, obj) -> str:
        from django.conf import settings

        return str(settings.PLATFORM_COMMISSION_PERCENT)


class AdminPublisherUpdateSerializer(serializers.ModelSerializer):
    commission_override = serializers.DecimalField(
        max_digits=5, decimal_places=2, min_value=0, max_value=100,
        required=False, allow_null=True,
    )

    class Meta:
        model = Publisher
        fields = ["admin_note", "commission_override"]


class ReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=300, allow_blank=False)


class NoteSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=300, allow_blank=False)


class _SubmissionPublisherSerializer(serializers.ModelSerializer):
    class Meta:
        model = Publisher
        fields = ["id", "display_name", "slug"]


class BookSubmissionSerializer(serializers.ModelSerializer):
    author_name = serializers.CharField(source="author.name", read_only=True)
    cover_image = serializers.ImageField(read_only=True)
    has_pdf = serializers.BooleanField(read_only=True)
    has_audio = serializers.BooleanField(read_only=True)
    has_video = serializers.BooleanField(read_only=True)
    publisher = _SubmissionPublisherSerializer(read_only=True)
    # null = never approved (a new submission); else [{field, label, before,
    # after}] against the snapshot taken at the last approval.
    changes_since_approval = serializers.SerializerMethodField()

    class Meta:
        model = Book
        fields = [
            "id", "title", "author_name", "price", "description", "cover_image",
            "has_pdf", "has_audio", "has_video", "video_url", "review_status",
            "review_note", "created_at", "publisher", "changes_since_approval",
        ]

    def get_changes_since_approval(self, obj) -> list | None:
        from .publishing import changes_since_approval

        return changes_since_approval(obj)
