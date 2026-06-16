from django.conf import settings
from django.core.files.storage import FileSystemStorage
from django.db import models
from django.utils.text import slugify

# Paid content (PDFs and audiobooks) is stored here, OUTSIDE MEDIA_ROOT, so it
# is never reachable via the public /media/ URL — only through the
# ownership-checked streaming views.
protected_storage = FileSystemStorage(location=settings.PROTECTED_MEDIA_ROOT)


class Author(models.Model):
    name = models.CharField(max_length=120)
    bio = models.TextField(blank=True)

    def __str__(self):
        return self.name


class Book(models.Model):
    title = models.CharField(max_length=200)
    price = models.DecimalField(max_digits=8, decimal_places=2)
    published = models.DateField()
    in_stock = models.BooleanField(default=True)
    author = models.ForeignKey(
        Author,
        on_delete=models.CASCADE,
        related_name="books",
    )

    # --- Reading-store fields -------------------------------------------------
    description = models.TextField(blank=True, default="")
    cover_image = models.ImageField(upload_to="covers/", blank=True, null=True)
    pdf_file = models.FileField(
        storage=protected_storage, upload_to="pdfs/", blank=True, null=True
    )
    audio_file = models.FileField(
        storage=protected_storage, upload_to="audio/", blank=True, null=True
    )
    video_file = models.FileField(
        storage=protected_storage, upload_to="video/", blank=True, null=True
    )
    # Alternative to uploading: an external (e.g. CDN) video URL. When set, the
    # streaming endpoint redirects owners here instead of serving a local file.
    video_url = models.URLField(blank=True, default="")
    # Length of the audiobook in seconds (used to compute listening progress).
    audio_duration = models.PositiveIntegerField(blank=True, null=True)
    # Length of the video in seconds.
    video_duration = models.PositiveIntegerField(blank=True, null=True)
    page_count = models.PositiveIntegerField(blank=True, null=True)
    # When False the book is hidden from the public catalogue (draft).
    is_published = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.title

    @property
    def has_pdf(self) -> bool:
        return bool(self.pdf_file)

    @property
    def has_audio(self) -> bool:
        return bool(self.audio_file)

    @property
    def has_video(self) -> bool:
        return bool(self.video_file or self.video_url)


class Purchase(models.Model):
    """A user's ownership of a book (created by the simulated purchase flow)."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="purchases",
    )
    book = models.ForeignKey(
        Book, on_delete=models.CASCADE, related_name="purchases"
    )
    price_paid = models.DecimalField(max_digits=8, decimal_places=2)
    purchased_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user", "book")
        ordering = ["-purchased_at"]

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
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("user", "book")
        ordering = ["-updated_at"]
        verbose_name_plural = "reading progress"

    def __str__(self):
        return f"{self.user} @ {self.percent:.0f}% of {self.book}"


class Bookmark(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="bookmarks",
    )
    book = models.ForeignKey(
        Book, on_delete=models.CASCADE, related_name="bookmarks"
    )
    page = models.PositiveIntegerField()
    label = models.CharField(max_length=200, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["page"]

    def __str__(self):
        return f"Bookmark p{self.page} of {self.book}"


class Annotation(models.Model):
    """A page-level highlight/note: the selected text plus the user's note."""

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
    page = models.PositiveIntegerField()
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
    price = models.DecimalField(max_digits=8, decimal_places=2, default=0)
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
    collection = models.ForeignKey(
        Collection, on_delete=models.CASCADE, related_name="purchases"
    )
    price_paid = models.DecimalField(max_digits=8, decimal_places=2)
    purchased_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user", "collection")
        ordering = ["-purchased_at"]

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
    rating = models.PositiveSmallIntegerField()  # 1–5, validated in the serializer
    comment = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user", "book")
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.rating}★ by {self.user} on {self.book}"
