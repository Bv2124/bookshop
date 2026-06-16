from django.contrib import admin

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


class CollectionItemInline(admin.TabularInline):
    model = CollectionItem
    extra = 1
    autocomplete_fields = ["book"]


@admin.register(Collection)
class CollectionAdmin(admin.ModelAdmin):
    list_display = ["title", "price", "is_open", "is_published", "is_featured"]
    list_filter = ["is_open", "is_published", "is_featured"]
    list_editable = ["is_open", "is_published", "is_featured"]
    search_fields = ["title", "description", "tagline"]
    prepopulated_fields = {"slug": ("title",)}
    inlines = [CollectionItemInline]


@admin.register(CollectionPurchase)
class CollectionPurchaseAdmin(admin.ModelAdmin):
    list_display = ["user", "collection", "price_paid", "purchased_at"]
    search_fields = ["user__username", "collection__title"]
    autocomplete_fields = ["user", "collection"]


@admin.register(Author)
class AuthorAdmin(admin.ModelAdmin):
    list_display = ["name"]
    search_fields = ["name"]


@admin.register(Book)
class BookAdmin(admin.ModelAdmin):
    list_display = [
        "title",
        "author",
        "price",
        "is_published",
        "has_pdf",
        "has_audio",
        "has_video",
    ]
    list_filter = ["is_published", "in_stock", "author"]
    list_editable = ["price", "is_published"]
    search_fields = ["title", "author__name"]
    autocomplete_fields = ["author"]
    fieldsets = (
        ("Catalogue", {
            "fields": (
                "title", "author", "description", "price", "in_stock",
                "published", "is_published",
            )
        }),
        ("Media (upload here)", {
            "fields": (
                "cover_image", "pdf_file", "audio_file", "video_file", "video_url",
                "audio_duration", "video_duration", "page_count",
            ),
            "description": (
                "Cover images are public. PDFs, audiobooks, and videos are stored "
                "privately and only streamed to users who have purchased the book. "
                "For video you can either upload a file OR paste an external "
                "(CDN) URL in 'video url'."
            ),
        }),
    )

    @admin.display(boolean=True, description="PDF")
    def has_pdf(self, obj):
        return obj.has_pdf

    @admin.display(boolean=True, description="Audio")
    def has_audio(self, obj):
        return obj.has_audio

    @admin.display(boolean=True, description="Video")
    def has_video(self, obj):
        return obj.has_video


@admin.register(Purchase)
class PurchaseAdmin(admin.ModelAdmin):
    list_display = ["user", "book", "price_paid", "purchased_at"]
    list_filter = ["purchased_at"]
    search_fields = ["user__username", "book__title"]
    autocomplete_fields = ["user", "book"]


@admin.register(ReadingProgress)
class ReadingProgressAdmin(admin.ModelAdmin):
    list_display = ["user", "book", "last_page", "percent", "updated_at"]
    search_fields = ["user__username", "book__title"]


@admin.register(Review)
class ReviewAdmin(admin.ModelAdmin):
    list_display = ["user", "book", "rating", "created_at"]
    list_filter = ["rating"]
    search_fields = ["user__username", "book__title"]


admin.site.register(Bookmark)
admin.site.register(Annotation)
