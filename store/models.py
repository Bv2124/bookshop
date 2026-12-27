import os
from decimal import Decimal
from pathlib import Path

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.files.storage import FileSystemStorage
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q
from django.db.models.functions import Upper
from django.utils.deconstruct import deconstructible
from django.utils.functional import cached_property
from django.utils.text import slugify


@deconstructible
class ProtectedStorage(FileSystemStorage):
    """FileSystemStorage rooted at ``settings.PROTECTED_MEDIA_ROOT``.

    Takes NO constructor arguments on purpose: ``@deconstructible`` then
    serialises it into migrations as ``store.models.ProtectedStorage()`` instead
    of baking one developer's absolute path into the migration files (and the
    root is read lazily, so ``override_settings(PROTECTED_MEDIA_ROOT=...)``
    works in tests).
    """

    def __init__(self):
        super().__init__()

    @cached_property
    def base_location(self):
        return Path(settings.PROTECTED_MEDIA_ROOT)

    @cached_property
    def location(self):
        return os.path.abspath(self.base_location)

    def _clear_cached_properties(self, setting, **kwargs):
        if setting == "PROTECTED_MEDIA_ROOT":
            self.__dict__.pop("base_location", None)
            self.__dict__.pop("location", None)
        super()._clear_cached_properties(setting, **kwargs)


# Paid content (PDFs and audiobooks) is stored here, OUTSIDE MEDIA_ROOT, so it
# is never reachable via the public /media/ URL — only through the
# ownership-checked streaming views.
protected_storage = ProtectedStorage()


def get_protected_storage():
    """Storage for the paid files (PDF / audio / video).

    Local disk (``ProtectedStorage``) by default. When object storage is enabled
    (``AWS_STORAGE_BUCKET_NAME``), a PRIVATE S3/R2 location instead - see
    ``settings.PROTECTED_S3_OPTIONS``. Passed to the FileFields as a *callable* so
    the choice follows the environment and migrations record the function, not
    one machine's storage instance.
    """
    options = getattr(settings, "PROTECTED_S3_OPTIONS", None)
    if options:
        from storages.backends.s3 import S3Storage

        return S3Storage(**options)
    return protected_storage

# All money columns use this size. 10 digits with 2 decimals stores up to
# 99,999,999.99 — comfortably more than any single book/bundle price in INR
# (paise precision), with headroom so we never have to migrate the column again
# for a premium catalogue. Keep every price/amount field on these constants.
MONEY_MAX_DIGITS = 10
MONEY_DECIMAL_PLACES = 2


class Author(models.Model):
    name = models.CharField(max_length=120)
    bio = models.TextField(blank=True)

    class Meta:
        indexes = [models.Index(fields=["name"])]

    def __str__(self):
        return self.name


class Publisher(models.Model):
    """A seller on the platform: a member who applied, was approved by an admin,
    and can upload books that go live after review. One profile per user.

    Money model (see store/publishing.py): buyers pay the platform; every sale of
    one of the publisher's books is recorded as an ``EarningEntry`` with the
    commission taken at that moment, and the admin pays publishers out manually,
    recording each transfer as a ``Payout``.
    """

    class Status(models.TextChoices):
        PENDING = "pending", "Pending review"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        SUSPENDED = "suspended", "Suspended"

    class PayoutMethod(models.TextChoices):
        UPI = "upi", "UPI"
        BANK = "bank", "Bank transfer"

    # PROTECT: a publisher's ledger must outlive any attempt to delete the
    # account — deactivate the user instead.
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="publisher_profile",
    )
    display_name = models.CharField(max_length=120)
    slug = models.SlugField(max_length=140, unique=True, blank=True)
    bio = models.TextField(blank=True, default="")
    website = models.URLField(blank=True, default="")
    logo = models.ImageField(upload_to="publishers/", blank=True, null=True)

    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.PENDING
    )
    # Shown to the publisher (why they were rejected / suspended).
    status_note = models.CharField(max_length=300, blank=True, default="")
    # Internal only.
    admin_note = models.TextField(blank=True, default="")

    # Platform's cut, in percent. NULL = use settings.PLATFORM_COMMISSION_PERCENT.
    commission_override = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(0), MaxValueValidator(100)],
    )

    # PRIVATE: where the admin sends the money (UPI id / bank details).
    payout_method = models.CharField(
        max_length=10, choices=PayoutMethod.choices, blank=True, default=""
    )
    payout_details = models.TextField(blank=True, default="")

    created_at = models.DateTimeField(auto_now_add=True)
    approved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["display_name"]
        indexes = [models.Index(fields=["status"])]

    def __str__(self):
        return self.display_name

    @property
    def commission_percent(self) -> Decimal:
        if self.commission_override is not None:
            return self.commission_override
        return Decimal(str(getattr(settings, "PLATFORM_COMMISSION_PERCENT", 20)))

    @property
    def is_approved(self) -> bool:
        return self.status == self.Status.APPROVED

    def save(self, *args, **kwargs):
        if not self.slug:
            base = slugify(self.display_name) or "publisher"
            slug, n = base, 2
            while Publisher.objects.exclude(pk=self.pk).filter(slug=slug).exists():
                slug = f"{base}-{n}"
                n += 1
            self.slug = slug
        super().save(*args, **kwargs)


class Category(models.Model):
    """A browsable shelf/genre a book can belong to (Education, Thriller...).
    One per book (``Book.category``) so the catalogue can be filtered by it.

    Two levels at most: a top-level category (``parent`` empty) can have
    sub-categories (Education > Science). A book is filed under the most specific
    one; browsing a parent shelf also lists the books in its sub-categories."""

    name = models.CharField(max_length=80)
    slug = models.SlugField(max_length=100, unique=True, blank=True)
    parent = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="children",
        help_text="Leave empty for a top-level category.",
    )
    sort_order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "name"]
        verbose_name_plural = "categories"

    def __str__(self):
        return f"{self.parent.name} › {self.name}" if self.parent_id else self.name

    def clean(self):
        super().clean()
        if self.parent_id:
            if self.pk and self.parent_id == self.pk:
                raise ValidationError({"parent": "A category can't be its own parent."})
            if self.parent.parent_id:
                raise ValidationError(
                    {"parent": "Sub-categories can't be nested more than one level deep."}
                )
            if self.pk and self.children.exists():
                raise ValidationError(
                    {"parent": "This category has sub-categories, so it must stay top-level."}
                )

    def save(self, *args, **kwargs):
        if not self.slug:
            base = slugify(self.name) or "category"
            slug, n = base, 2
            while Category.objects.exclude(pk=self.pk).filter(slug=slug).exists():
                slug = f"{base}-{n}"
                n += 1
            self.slug = slug
        super().save(*args, **kwargs)


class Book(models.Model):
    class ReviewStatus(models.TextChoices):
        DRAFT = "draft", "Draft"
        PENDING = "pending", "Pending review"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    # Who sells it. NULL = the platform's own catalogue (admin-managed).
    publisher = models.ForeignKey(
        "Publisher",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="books",
    )
    # Moderation for publisher books. Platform books are always "approved".
    # Only an approved book can be live (is_published).
    review_status = models.CharField(
        max_length=20, choices=ReviewStatus.choices, default=ReviewStatus.APPROVED
    )
    review_note = models.CharField(max_length=300, blank=True, default="")
    # The review-relevant fields as they stood when an admin last approved the
    # book (see publishing.review_snapshot), so a resubmission can show the
    # reviewer exactly what changed. NULL = never approved.
    approved_snapshot = models.JSONField(null=True, blank=True, editable=False)

    # SET_NULL: removing a category just un-shelves its books.
    category = models.ForeignKey(
        "Category",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="books",
    )

    title = models.CharField(max_length=200)
    # Price in the store currency (INR by default — see settings.PAYMENTS_CURRENCY).
    # 0 means "free": checkout grants it without a gateway (see commerce.py).
    price = models.DecimalField(
        max_digits=MONEY_MAX_DIGITS,
        decimal_places=MONEY_DECIMAL_PLACES,
        validators=[MinValueValidator(0)],
    )
    published = models.DateField()
    # When False the book stays visible but can't be bought (checkout refuses).
    in_stock = models.BooleanField(default=True)
    # PROTECT: deleting an author must never wipe their catalogue (and every
    # purchase of it) — reassign or delete the books first.
    author = models.ForeignKey(
        Author,
        on_delete=models.PROTECT,
        related_name="books",
    )

    # --- Reading-store fields -------------------------------------------------
    description = models.TextField(blank=True, default="")
    cover_image = models.ImageField(upload_to="covers/", blank=True, null=True)
    # ~400px webp made from cover_image (see _make_cover_thumb): list/grid views use
    # this, so a page of 20 covers is ~200 KB instead of ~1 MB on a slow connection.
    cover_thumb = models.ImageField(
        upload_to="covers/thumbs/", blank=True, null=True, editable=False
    )
    pdf_file = models.FileField(
        storage=get_protected_storage, upload_to="pdfs/", blank=True, null=True
    )
    audio_file = models.FileField(
        storage=get_protected_storage, upload_to="audio/", blank=True, null=True
    )
    video_file = models.FileField(
        storage=get_protected_storage, upload_to="video/", blank=True, null=True
    )
    # Alternative to uploading: an external (e.g. CDN) video URL. When set, the
    # streaming endpoint redirects owners here instead of serving a local file.
    video_url = models.URLField(blank=True, default="")
    # Optional WebVTT subtitles for the video. Protected like the media itself and
    # streamed with a "captions" ticket (see BookViewSet.captions).
    video_captions = models.FileField(
        storage=get_protected_storage, upload_to="captions/", blank=True, null=True
    )
    # Length of the audiobook in seconds (used to compute listening progress).
    audio_duration = models.PositiveIntegerField(blank=True, null=True)
    # Length of the video in seconds.
    video_duration = models.PositiveIntegerField(blank=True, null=True)
    page_count = models.PositiveIntegerField(blank=True, null=True)
    # How many opening pages anyone may read for free before buying (0 = no
    # sample). Never more than total-1 pages, whatever this says (see samples.py).
    sample_pages = models.PositiveSmallIntegerField(default=5)
    # The page the sample starts on, so it can open on a strong chapter instead of
    # the title and contents pages.
    sample_start_page = models.PositiveIntegerField(
        default=1, validators=[MinValueValidator(1)]
    )
    # When False the book is hidden from the public catalogue (draft).
    is_published = models.BooleanField(default=True)
    # "Keep learning": other catalogue books worth reading next. One-directional
    # (A -> B does not imply B -> A); shown on the book page, published ones only.
    related_books = models.ManyToManyField(
        "self", symmetrical=False, blank=True, related_name="recommended_by"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    # Bumped on every save(); the offline manifest uses it to tell clients a
    # book's details changed. (QuerySet.update() does not touch it.)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            # The catalogue is "published books, by title" (default order) or by
            # newest; publishers manage "my books by review state".
            models.Index(fields=["is_published", "title"]),
            models.Index(fields=["is_published", "-created_at"]),
            models.Index(fields=["publisher", "review_status"]),
            # The admin review queue filters on the state alone ("all pending").
            models.Index(fields=["review_status"]),
        ]

    def __str__(self):
        return self.title

    def save(self, *args, **kwargs):
        # A freshly assigned upload is not "committed" until super().save() stores it.
        new_cover = bool(self.cover_image) and not getattr(self.cover_image, "_committed", True)
        super().save(*args, **kwargs)
        if self.cover_image and (new_cover or not self.cover_thumb):
            self._make_cover_thumb()

    def _make_cover_thumb(self) -> None:
        """Build the small cover. Best-effort: a missing/corrupt file must never
        break saving a book, so failures are logged and the full cover is used."""
        import io
        import logging

        from django.core.files.base import ContentFile
        from PIL import Image

        try:
            self.cover_image.open("rb")
            try:
                img = Image.open(self.cover_image)
                img.load()
            finally:
                self.cover_image.close()
            img = img.convert("RGB")
            img.thumbnail((400, 534))  # keeps the 3:4 cover shape
            buf = io.BytesIO()
            img.save(buf, "WEBP", quality=72, method=4)  # 4 ~ 2x faster than 6, same size/quality to the eye
            if self.cover_thumb:
                self.cover_thumb.delete(save=False)  # don't orphan the old one
            self.cover_thumb.save(f"thumb-{self.pk}.webp", ContentFile(buf.getvalue()), save=False)
            type(self).objects.filter(pk=self.pk).update(cover_thumb=self.cover_thumb.name)
        except Exception:  # noqa: BLE001 - deliberately broad, see docstring
            logging.getLogger("store").warning(
                "Could not build a cover thumbnail for book %s", self.pk, exc_info=True
            )

    @property
    def has_pdf(self) -> bool:
        return bool(self.pdf_file)

    @property
    def has_audio(self) -> bool:
        return bool(self.audio_file)

    @property
    def has_video(self) -> bool:
        return bool(self.video_file or self.video_url)

    @property
    def has_captions(self) -> bool:
        return bool(self.video_captions)


class BookChapter(models.Model):
    """A chapter of a book, located in each format it exists in: the PDF page it
    starts on and where it starts in the audiobook and the video (seconds).
    Any of the three may be blank when that format doesn't have the chapter.

    Chapters drive the chapter lists and scrubber marks in the players, "sleep at
    the end of this chapter", end-of-chapter checkpoints, and read-along (an audio
    position is mapped to a PDF page between chapters that have both)."""

    book = models.ForeignKey(Book, on_delete=models.CASCADE, related_name="chapters")
    title = models.CharField(max_length=200)
    position = models.PositiveSmallIntegerField(default=0)
    page = models.PositiveIntegerField(null=True, blank=True)
    audio_start = models.FloatField(null=True, blank=True)
    video_start = models.FloatField(null=True, blank=True)

    class Meta:
        ordering = ["position", "id"]

    def __str__(self):
        return f"{self.book}: {self.title}"


class Purchase(models.Model):
    """A user's ownership of a book (created by the simulated purchase flow)."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="purchases",
    )
    # PROTECT: a book someone paid for can be unpublished, never deleted.
    book = models.ForeignKey(
        Book, on_delete=models.PROTECT, related_name="purchases"
    )
    price_paid = models.DecimalField(
        max_digits=MONEY_MAX_DIGITS, decimal_places=MONEY_DECIMAL_PLACES
    )
    purchased_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user", "book")
        ordering = ["-purchased_at"]
        # "my library, newest first" reads straight off this index.
        indexes = [models.Index(fields=["user", "-purchased_at"])]

    def __str__(self):
        return f"{self.user} owns {self.book}"


class ReadingProgress(models.Model):
    """Per-user, per-book reading/listening position. Upserted as they read."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="progress",
    )
    book = models.ForeignKey(
        Book, on_delete=models.CASCADE, related_name="progress"
    )
    last_page = models.PositiveIntegerField(default=1)
    # Audiobook playback position in seconds.
    audio_position = models.FloatField(default=0)
    # Video playback position in seconds.
    video_position = models.FloatField(default=0)
    # 0–100, reflecting whichever medium the user last engaged with.
    percent = models.FloatField(default=0)
    # The format of the last save ("read" / "listen" / "watch"), so "continue"
    # buttons and reminder emails open the one they were actually using.
    last_medium = models.CharField(max_length=6, blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("user", "book")
        ordering = ["-updated_at"]
        verbose_name_plural = "reading progress"

    def __str__(self):
        return f"{self.user} @ {self.percent:.0f}% of {self.book}"


class Bookmark(models.Model):
    """A saved place: a PDF page, or a moment (``position`` seconds) in the
    audiobook or video."""

    MEDIUM_CHOICES = [("pdf", "PDF"), ("audio", "Audio"), ("video", "Video")]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="bookmarks",
    )
    book = models.ForeignKey(
        Book, on_delete=models.CASCADE, related_name="bookmarks"
    )
    page = models.PositiveIntegerField(default=1)
    medium = models.CharField(max_length=5, choices=MEDIUM_CHOICES, default="pdf")
    position = models.FloatField(null=True, blank=True)
    label = models.CharField(max_length=200, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["page", "position"]

    def __str__(self):
        return f"Bookmark p{self.page} of {self.book}"


class Annotation(models.Model):
    """A highlight/note: on a PDF page (selected text plus the note), or at a
    moment (``position`` seconds) in the audiobook or video."""

    MEDIUM_CHOICES = [("pdf", "PDF"), ("audio", "Audio"), ("video", "Video")]

    COLOR_CHOICES = [
        ("yellow", "Yellow"),
        ("green", "Green"),
        ("blue", "Blue"),
        ("pink", "Pink"),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="annotations",
    )
    book = models.ForeignKey(
        Book, on_delete=models.CASCADE, related_name="annotations"
    )
    page = models.PositiveIntegerField(default=1)
    medium = models.CharField(max_length=5, choices=MEDIUM_CHOICES, default="pdf")
    position = models.FloatField(null=True, blank=True)
    quoted_text = models.TextField(blank=True)
    note = models.TextField(blank=True)
    color = models.CharField(max_length=10, choices=COLOR_CHOICES, default="yellow")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["page", "created_at"]

    def __str__(self):
        return f"Annotation p{self.page} of {self.book}"


class Collection(models.Model):
    """A curated bundle of books (e.g. "1 Year MBA", "Software Engineer in a
    Week"). Collections are openly browsable by everyone. Access to *reading*
    the books inside follows store/access.py:

    * ``is_open`` collections are free to read for any signed-in user.
    * otherwise a user reads a book if they bought it individually OR bought the
      whole collection (``price`` > 0 makes the bundle purchasable).
    """

    title = models.CharField(max_length=200)
    slug = models.SlugField(max_length=220, unique=True, blank=True)
    description = models.TextField(blank=True, default="")
    # Short marketing line shown on the home-screen brochure.
    tagline = models.CharField(max_length=240, blank=True, default="")
    # Price to buy the WHOLE collection at once (0 = not sold as a bundle).
    price = models.DecimalField(
        max_digits=MONEY_MAX_DIGITS,
        decimal_places=MONEY_DECIMAL_PLACES,
        default=0,
        validators=[MinValueValidator(0)],
    )
    # When True, every book in the collection is free to read for signed-in users.
    is_open = models.BooleanField(default=False)
    # When True the collection is hidden from the public listing (draft).
    is_published = models.BooleanField(default=True)

    cover_image = models.ImageField(upload_to="collections/", blank=True, null=True)

    # --- Home-screen brochure (advertisement) --------------------------------
    # Surface this collection in the rotating brochure on the home page.
    is_featured = models.BooleanField(default=False)
    # Brochure media — any/all may be set; the carousel renders what's present.
    # All are PUBLIC (served from MEDIA) because they're promotional.
    promo_image = models.ImageField(upload_to="collections/promo/", blank=True, null=True)
    promo_video_url = models.URLField(blank=True, default="")  # YouTube or CDN
    promo_audio = models.FileField(upload_to="collections/promo/", blank=True, null=True)

    books = models.ManyToManyField(
        "Book", through="CollectionItem", related_name="collections"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["is_published", "is_featured"]),
            # store/access.py and the library ask "which free shelves are live?".
            models.Index(fields=["is_open", "is_published"]),
        ]

    def __str__(self):
        return self.title

    def save(self, *args, **kwargs):
        if not self.slug:
            base = slugify(self.title) or "collection"
            slug, n = base, 2
            while Collection.objects.exclude(pk=self.pk).filter(slug=slug).exists():
                slug = f"{base}-{n}"
                n += 1
            self.slug = slug
        super().save(*args, **kwargs)


class CollectionItem(models.Model):
    """A book's membership in a collection, with an explicit display order."""

    collection = models.ForeignKey(
        Collection, on_delete=models.CASCADE, related_name="items"
    )
    book = models.ForeignKey(
        Book, on_delete=models.CASCADE, related_name="collection_items"
    )
    position = models.PositiveIntegerField(default=0)

    class Meta:
        unique_together = ("collection", "book")
        ordering = ["position", "id"]

    def __str__(self):
        return f"{self.book} in {self.collection}"


class CollectionPurchase(models.Model):
    """A user's ownership of a whole collection (grants all its books)."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="collection_purchases",
    )
    # PROTECT: a bundle someone paid for can be unpublished, never deleted.
    collection = models.ForeignKey(
        Collection, on_delete=models.PROTECT, related_name="purchases"
    )
    price_paid = models.DecimalField(
        max_digits=MONEY_MAX_DIGITS, decimal_places=MONEY_DECIMAL_PLACES
    )
    purchased_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user", "collection")
        ordering = ["-purchased_at"]
        indexes = [models.Index(fields=["user", "-purchased_at"])]

    def __str__(self):
        return f"{self.user} owns collection {self.collection}"


class Review(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="reviews",
    )
    book = models.ForeignKey(
        Book, on_delete=models.CASCADE, related_name="reviews"
    )
    # 1–5. Bounded on the model (and by a DB constraint) so the admin / shell
    # can't skew average_rating, not just the API serializer.
    rating = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(1), MaxValueValidator(5)]
    )
    comment = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user", "book")
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["book", "-created_at"])]
        constraints = [
            models.CheckConstraint(
                condition=Q(rating__gte=1, rating__lte=5),
                name="review_rating_1_to_5",
            ),
        ]

    def __str__(self):
        return f"{self.rating}★ by {self.user} on {self.book}"


class EmailOTP(models.Model):
    """A one-time 6-digit code emailed to a user to verify their address or
    authorise a password reset.

    The code itself is never stored — only a salted hash (via Django's password
    hashers), so a database leak can't reveal live codes. Security rests on three
    limits: a short expiry, a hard cap on wrong guesses, and single use
    (``consumed_at``). See ``store/emails.py`` for issue/verify helpers.
    """

    class Purpose(models.TextChoices):
        SIGNUP = "signup", "Email verification"
        RESET = "reset", "Password reset"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="otps"
    )
    purpose = models.CharField(max_length=10, choices=Purpose.choices)
    # Salted hash of the 6-digit code (make_password/check_password).
    code_hash = models.CharField(max_length=256)
    attempts = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    consumed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["user", "purpose", "consumed_at"])]

    def __str__(self):
        return f"{self.get_purpose_display()} OTP for {self.user} ({'used' if self.consumed_at else 'active'})"


class EmailVerification(models.Model):
    """Records that a user proved control of an email address.

    Stores the address that was verified (not just a boolean) so changing the
    email invalidates the claim: ``is_current_for`` compares the stored value to
    the user's live ``email``. Verification is *recorded, not enforced* — signup
    still returns a working token — so introducing it doesn't lock out the
    accounts that already exist.
    """

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="email_verification",
    )
    email = models.EmailField()
    verified_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.email} verified for {self.user}"

    def is_current_for(self, user) -> bool:
        return bool(user.email) and self.email.lower() == user.email.lower()


class Payment(models.Model):
    """A single payment attempt for a book or a collection, with a complete
    gateway audit trail.

    Lifecycle (see store/commerce.py + store/views.py):

        CREATED  -- checkout started; a gateway order exists, nothing charged yet
          │
          ├──▶ PAID      -- signature/webhook verified; ownership granted
          │      └──▶ REFUNDED -- money returned (refund.processed webhook / ops)
          └──▶ FAILED    -- gateway reported failure or verification failed

    Free items (price 0) skip the gateway entirely: the row is created PAID with
    ``gateway=FREE`` and ``amount=0`` so the library/receipts stay uniform.

    The ``amount`` is recorded server-side from the catalogue price at checkout
    time, so it is the authoritative record of what the user was charged even if
    the catalogue price changes later. Exactly one of ``book``/``collection`` is
    set, matching ``kind``.
    """

    class Status(models.TextChoices):
        CREATED = "created", "Created"
        PAID = "paid", "Paid"
        FAILED = "failed", "Failed"
        REFUNDED = "refunded", "Refunded"

    class Kind(models.TextChoices):
        BOOK = "book", "Book"
        COLLECTION = "collection", "Collection"

    class Gateway(models.TextChoices):
        RAZORPAY = "razorpay", "Razorpay"
        # "dev" = the no-gateway developer checkout (never used in production;
        # see payments.dev_checkout_allowed). Kept distinct so reports can
        # exclude non-real money trivially.
        DEV = "dev", "Developer (no real charge)"
        # "free" = a ₹0 item granted at checkout without any gateway. Also
        # excluded from revenue reports.
        FREE = "free", "Free (no charge)"

    # PROTECT: payments are the money audit trail (order ids, amounts,
    # signatures) — deactivate a user with order history instead of deleting.
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="payments",
    )
    kind = models.CharField(max_length=20, choices=Kind.choices)
    book = models.ForeignKey(
        Book, on_delete=models.SET_NULL, null=True, blank=True, related_name="payments"
    )
    collection = models.ForeignKey(
        Collection,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="payments",
    )

    amount = models.DecimalField(
        max_digits=MONEY_MAX_DIGITS, decimal_places=MONEY_DECIMAL_PLACES
    )
    currency = models.CharField(max_length=3, default="INR")
    gateway = models.CharField(
        max_length=20, choices=Gateway.choices, default=Gateway.RAZORPAY
    )

    # Gateway identifiers. ``gateway_order_id`` is created up-front and is the
    # key we look up by during verify/webhook, so it's unique + indexed. The
    # payment id and signature arrive only after a successful charge.
    gateway_order_id = models.CharField(max_length=64, unique=True)
    gateway_payment_id = models.CharField(max_length=64, blank=True, default="")
    gateway_signature = models.CharField(max_length=256, blank=True, default="")

    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.CREATED
    )
    error_message = models.CharField(max_length=300, blank=True, default="")

    # Promo code applied at checkout. ``amount`` is always what was actually
    # charged (original price minus ``discount_amount``), so publisher earnings,
    # refunds and gateway amount checks all work off the paid figure.
    promo = models.ForeignKey(
        "PromoCode",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="payments",
    )
    # Snapshot of the code text, so receipts survive the code being deleted.
    promo_code = models.CharField(max_length=40, blank=True, default="")
    discount_amount = models.DecimalField(
        max_digits=MONEY_MAX_DIGITS, decimal_places=MONEY_DECIMAL_PLACES,
        null=True, blank=True,
    )
    # Set once the "you left something in your cart" email went out.
    reminder_sent_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "status"]),
            models.Index(fields=["status", "created_at"]),
            models.Index(fields=["user", "-created_at"]),
        ]

    def __str__(self):
        target = self.book or self.collection or "?"
        return f"{self.get_status_display()} · {self.amount} {self.currency} · {target}"

    @property
    def is_paid(self) -> bool:
        return self.status == self.Status.PAID

    @property
    def description(self) -> str:
        """Human label for the line item (shown on the checkout screen)."""
        if self.kind == self.Kind.BOOK and self.book:
            return self.book.title
        if self.kind == self.Kind.COLLECTION and self.collection:
            return f"{self.collection.title} (collection)"
        return "Purchase"


class Payout(models.Model):
    """A manual transfer from the platform to a publisher, recorded by an admin
    after the money has actually been sent (bank/UPI). Recording one settles every
    outstanding ``EarningEntry`` of that publisher at that moment."""

    publisher = models.ForeignKey(
        Publisher, on_delete=models.PROTECT, related_name="payouts"
    )
    amount = models.DecimalField(
        max_digits=MONEY_MAX_DIGITS, decimal_places=MONEY_DECIMAL_PLACES
    )
    # The bank/UPI transaction reference — what you'd quote if it's ever disputed.
    reference = models.CharField(max_length=120)
    note = models.CharField(max_length=300, blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Payout {self.amount} to {self.publisher} ({self.reference})"


class EarningEntry(models.Model):
    """One line of a publisher's ledger. Signed: sales are positive, refunds are
    negative reversals of the original sale. The balance owed is the sum of
    ``net`` over entries not yet attached to a ``Payout``.

    ``commission_percent`` is a snapshot, so changing a publisher's rate later
    never rewrites history. ``book_title`` is a snapshot too, so the ledger still
    reads properly if the book is ever removed.
    """

    class Kind(models.TextChoices):
        SALE = "sale", "Sale"
        REFUND = "refund", "Refund"

    publisher = models.ForeignKey(
        Publisher, on_delete=models.PROTECT, related_name="entries"
    )
    payment = models.ForeignKey(
        "Payment", on_delete=models.PROTECT, related_name="earning_entries"
    )
    book = models.ForeignKey(
        Book,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="earning_entries",
    )
    book_title = models.CharField(max_length=200, blank=True, default="")
    kind = models.CharField(max_length=10, choices=Kind.choices)

    gross = models.DecimalField(
        max_digits=MONEY_MAX_DIGITS, decimal_places=MONEY_DECIMAL_PLACES
    )
    commission_percent = models.DecimalField(max_digits=5, decimal_places=2)
    commission = models.DecimalField(
        max_digits=MONEY_MAX_DIGITS, decimal_places=MONEY_DECIMAL_PLACES
    )
    net = models.DecimalField(
        max_digits=MONEY_MAX_DIGITS, decimal_places=MONEY_DECIMAL_PLACES
    )

    payout = models.ForeignKey(
        Payout,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="entries",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            # A payment can credit a given book once, and be reversed once.
            models.UniqueConstraint(
                fields=["payment", "book", "kind"], name="uniq_entry_per_payment_book_kind"
            )
        ]
        indexes = [models.Index(fields=["publisher", "payout"])]

    def __str__(self):
        return f"{self.get_kind_display()} {self.net} for {self.publisher}"


class BookLink(models.Model):
    """An external "further learning" resource attached to a book (article,
    video, course...). Opens in a new tab; never fetched or proxied by us."""

    class Kind(models.TextChoices):
        ARTICLE = "article", "Article"
        VIDEO = "video", "Video"
        COURSE = "course", "Course"
        BOOK = "book", "Book"
        TOOL = "tool", "Tool"

    book = models.ForeignKey(Book, on_delete=models.CASCADE, related_name="links")
    title = models.CharField(max_length=160)
    url = models.URLField(max_length=500)
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.ARTICLE)
    description = models.CharField(max_length=300, blank=True, default="")
    position = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["position", "id"]

    def __str__(self):
        return f"{self.title} ({self.book})"


class Quiz(models.Model):
    """A short multiple-choice check on what a book taught. One per book."""

    book = models.OneToOneField(Book, on_delete=models.CASCADE, related_name="quiz")
    title = models.CharField(max_length=160, blank=True, default="")
    description = models.CharField(max_length=300, blank=True, default="")
    pass_percent = models.PositiveSmallIntegerField(
        default=70, validators=[MaxValueValidator(100)]
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name_plural = "quizzes"

    def __str__(self):
        return self.title or f"Quiz: {self.book}"


class QuizQuestion(models.Model):
    quiz = models.ForeignKey(Quiz, on_delete=models.CASCADE, related_name="questions")
    text = models.CharField(max_length=400)
    # Shown after answering, whether right or wrong - the "learning" part.
    explanation = models.CharField(max_length=500, blank=True, default="")
    position = models.PositiveSmallIntegerField(default=0)
    # Optional: the chapter this question checks. Such questions are also offered
    # as a quick "checkpoint" when the reader finishes that chapter.
    chapter = models.ForeignKey(
        BookChapter, on_delete=models.SET_NULL, null=True, blank=True, related_name="questions"
    )

    class Meta:
        ordering = ["position", "id"]

    def __str__(self):
        return self.text[:60]


class QuizChoice(models.Model):
    question = models.ForeignKey(
        QuizQuestion, on_delete=models.CASCADE, related_name="choices"
    )
    text = models.CharField(max_length=300)
    is_correct = models.BooleanField(default=False)
    position = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["position", "id"]

    def __str__(self):
        return self.text[:60]


class QuizAttempt(models.Model):
    """One submitted run of a quiz (every attempt is kept; the best one counts)."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="quiz_attempts"
    )
    quiz = models.ForeignKey(Quiz, on_delete=models.CASCADE, related_name="attempts")
    score = models.PositiveSmallIntegerField()
    total = models.PositiveSmallIntegerField()
    percent = models.PositiveSmallIntegerField()
    passed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["user", "quiz"])]


# ---------------------------------------------------------------------------
# Wishlist, promo codes, certificates, activity, analytics, profile
# ---------------------------------------------------------------------------

class WishlistItem(models.Model):
    """A book a user saved for later."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="wishlist_items"
    )
    book = models.ForeignKey(Book, on_delete=models.CASCADE, related_name="wishlisted_by")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["user", "book"], name="uniq_wishlist_user_book"),
        ]
        indexes = [models.Index(fields=["user", "-created_at"])]

    def __str__(self):
        return f"{self.user} wants {self.book}"


class PromoCode(models.Model):
    """A discount code. Exactly one of ``percent_off`` / ``amount_off`` is set.

    Codes are stored upper-case and unique case-insensitively. A redemption is
    only written when the discounted payment actually COMPLETES
    (store/commerce.py), never when it is merely started.
    """

    class AppliesTo(models.TextChoices):
        ALL = "all", "Any book or collection"
        BOOKS = "books", "Books only"
        COLLECTIONS = "collections", "Collections only"

    code = models.CharField(max_length=40)
    percent_off = models.PositiveSmallIntegerField(
        null=True, blank=True,
        validators=[MinValueValidator(1), MaxValueValidator(100)],
        help_text="1-100. Leave empty when using a flat amount.",
    )
    amount_off = models.DecimalField(
        max_digits=MONEY_MAX_DIGITS, decimal_places=MONEY_DECIMAL_PLACES,
        null=True, blank=True, validators=[MinValueValidator(Decimal("0.01"))],
        help_text="Flat discount in the store currency. Leave empty when using a percentage.",
    )
    active = models.BooleanField(default=True)
    valid_from = models.DateTimeField(null=True, blank=True)
    valid_until = models.DateTimeField(null=True, blank=True)
    max_redemptions = models.PositiveIntegerField(
        null=True, blank=True, help_text="Total uses across all users. Empty = unlimited."
    )
    per_user_limit = models.PositiveSmallIntegerField(default=1)
    min_amount = models.DecimalField(
        max_digits=MONEY_MAX_DIGITS, decimal_places=MONEY_DECIMAL_PLACES,
        null=True, blank=True, help_text="Minimum item price for the code to apply.",
    )
    applies_to = models.CharField(
        max_length=12, choices=AppliesTo.choices, default=AppliesTo.ALL
    )
    # Optional: restrict the code to one specific item.
    book = models.ForeignKey(
        Book, on_delete=models.CASCADE, null=True, blank=True, related_name="promo_codes"
    )
    collection = models.ForeignKey(
        Collection, on_delete=models.CASCADE, null=True, blank=True, related_name="promo_codes"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(Upper("code"), name="uniq_promo_code_ci"),
            models.CheckConstraint(
                condition=(
                    Q(percent_off__isnull=False, amount_off__isnull=True)
                    | Q(percent_off__isnull=True, amount_off__isnull=False)
                ),
                name="promo_percent_xor_amount",
            ),
            models.CheckConstraint(
                condition=Q(percent_off__isnull=True)
                | (Q(percent_off__gte=1) & Q(percent_off__lte=100)),
                name="promo_percent_1_to_100",
            ),
        ]

    def __str__(self):
        return self.code

    def clean(self):
        from django.core.exceptions import ValidationError

        if (self.percent_off is None) == (self.amount_off is None):
            raise ValidationError("Set either a percentage or a flat amount (not both).")
        if self.valid_from and self.valid_until and self.valid_until <= self.valid_from:
            raise ValidationError("'Valid until' must be after 'valid from'.")

    def save(self, *args, **kwargs):
        self.code = (self.code or "").strip().upper()
        super().save(*args, **kwargs)

    @property
    def description(self) -> str:
        if self.percent_off is not None:
            return f"{self.percent_off}% off"
        return f"{self.amount_off} off"


class PromoRedemption(models.Model):
    """One completed use of a promo code. ``payment`` is one-to-one, so a payment
    (completed by both the browser verify and the webhook) can only count once."""

    promo = models.ForeignKey(PromoCode, on_delete=models.PROTECT, related_name="redemptions")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="promo_redemptions"
    )
    payment = models.OneToOneField(
        Payment, on_delete=models.PROTECT, related_name="promo_redemption"
    )
    amount_discounted = models.DecimalField(
        max_digits=MONEY_MAX_DIGITS, decimal_places=MONEY_DECIMAL_PLACES
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["promo", "user"])]

    def __str__(self):
        return f"{self.promo} used by {self.user}"


class Certificate(models.Model):
    """Awarded the first time a reader passes a book's quiz. ``score`` is the
    percentage of the attempt that earned it. The ``code`` is public: anyone with
    it can verify the certificate (name shown as first name + last initial)."""

    code = models.CharField(max_length=24, unique=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="certificates"
    )
    book = models.ForeignKey(Book, on_delete=models.CASCADE, related_name="certificates")
    attempt = models.ForeignKey(
        QuizAttempt, on_delete=models.SET_NULL, null=True, blank=True, related_name="certificates"
    )
    score = models.PositiveSmallIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["user", "book"], name="uniq_certificate_user_book"),
        ]

    def __str__(self):
        return f"Certificate {self.code} ({self.user} / {self.book})"


class ReadingActivity(models.Model):
    """One row per user per day they read, listened or watched (drives streaks).
    ``events`` counts the progress saves that day; the day is computed in
    ``settings.ACTIVITY_TIMEZONE`` (UTC unless configured)."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="reading_activity"
    )
    date = models.DateField()
    events = models.PositiveIntegerField(default=1)
    # Time spent reading/listening/watching that day, reported by the players
    # (for the daily goal). Approximate by design: clients report capped chunks.
    seconds = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-date"]
        verbose_name_plural = "reading activity"
        constraints = [
            models.UniqueConstraint(fields=["user", "date"], name="uniq_activity_user_date"),
        ]

    def __str__(self):
        return f"{self.user} active on {self.date}"


class AnalyticsEvent(models.Model):
    """A first-party product event (see store/analytics.py). Holds no PII: a
    numeric user id and a client-generated session id, never emails or names."""

    name = models.CharField(max_length=40)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="+",
    )
    session = models.CharField(max_length=64, null=True, blank=True)
    props = models.JSONField(default=dict, blank=True)
    path = models.CharField(max_length=300, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["name", "created_at"]),
            models.Index(fields=["created_at"]),
        ]

    def __str__(self):
        return f"{self.name} @ {self.created_at:%Y-%m-%d %H:%M}"


class UserProfile(models.Model):
    """Per-user preferences that don't belong on the auth User. Created lazily
    (see ``profile_for``); a user without a row has the defaults."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="profile"
    )
    # Reminder / new-release emails. Transactional mail (codes, receipts) ignores it.
    marketing_opt_in = models.BooleanField(default=True)
    # Minutes a day the reader wants to spend with their books (0 = no goal).
    daily_goal_minutes = models.PositiveSmallIntegerField(default=15)
    last_engagement_email_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f"Profile of {self.user}"


def profile_for(user) -> "UserProfile":
    """The user's profile, created on first use."""
    profile, _ = UserProfile.objects.get_or_create(user=user)
    return profile


class StoredMediaFile(models.Model):
    """A durable copy of one PUBLIC media file (cover, thumbnail, collection image,
    publisher logo), keyed by its storage name, e.g. "covers/dune.jpg".

    Written by ``store.db_storage.DatabaseBackedStorage``. Render's free disk is
    wiped on every deploy and when the instance sleeps, but Postgres is not, so the
    disk becomes a cache that refills itself from these rows. Paid PDFs, audio and
    video never come here (they use the protected storage).
    """

    name = models.CharField(max_length=255, unique=True)
    data = models.BinaryField()
    size = models.PositiveIntegerField()
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.name} ({self.size} bytes)"
