from django.conf import settings
from django.core.files.storage import FileSystemStorage
from django.db import models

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
