from django.contrib import admin

from .models import (
    Annotation,
    Author,
    Book,
    Bookmark,
    Collection,
    CollectionItem,
    CollectionPurchase,
    EmailOTP,
    EarningEntry,
    EmailVerification,
    Payment,
    Payout,
    Publisher,
    Purchase,
    ReadingProgress,
    Review,
)


@admin.register(Publisher)
class PublisherAdmin(admin.ModelAdmin):
    list_display = ["display_name", "user", "status", "commission_override", "created_at"]
    list_filter = ["status"]
    search_fields = ["display_name", "user__username", "user__email"]
    raw_id_fields = ["user"]
    prepopulated_fields = {"slug": ("display_name",)}
    # Status changes go through the console/API so approvals send their emails
    # and suspensions take the catalogue offline.
    readonly_fields = ["status", "approved_at", "created_at"]


class _ReadOnlyLedger(admin.ModelAdmin):
    """Money records are append-only: corrections are new entries, not edits."""

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(EarningEntry)
class EarningEntryAdmin(_ReadOnlyLedger):
    list_display = ["id", "publisher", "kind", "book_title", "gross", "commission", "net", "payout", "created_at"]
    list_filter = ["kind", "publisher"]
    search_fields = ["book_title", "publisher__display_name"]


@admin.register(Payout)
class PayoutAdmin(_ReadOnlyLedger):
    list_display = ["id", "publisher", "amount", "reference", "created_by", "created_at"]
    search_fields = ["reference", "publisher__display_name"]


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


@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    """Payments are an immutable audit trail — they're created/updated by the
    payment flow, never typed in by hand. Everything is read-only here so ops
    can investigate without risk of corrupting the record."""

    list_display = [
        "id", "user", "kind", "amount", "currency",
        "status", "gateway", "created_at",
    ]
    list_filter = ["status", "gateway", "kind", "currency", "created_at"]
    search_fields = [
        "user__username", "gateway_order_id", "gateway_payment_id",
        "book__title", "collection__title",
    ]
    autocomplete_fields = ["user", "book", "collection"]
    date_hierarchy = "created_at"
    readonly_fields = [
        "user", "kind", "book", "collection", "amount", "currency", "gateway",
        "gateway_order_id", "gateway_payment_id", "gateway_signature",
        "status", "error_message", "created_at", "updated_at",
    ]

    def has_add_permission(self, request):
        return False  # payments only ever originate from the checkout flow


@admin.register(ReadingProgress)
class ReadingProgressAdmin(admin.ModelAdmin):
    list_display = ["user", "book", "last_page", "percent", "updated_at"]
    search_fields = ["user__username", "book__title"]


@admin.register(Review)
class ReviewAdmin(admin.ModelAdmin):
    list_display = ["user", "book", "rating", "created_at"]
    list_filter = ["rating"]
    search_fields = ["user__username", "book__title"]


@admin.register(EmailOTP)
class EmailOTPAdmin(admin.ModelAdmin):
    """One-time codes, read-only.

    Nothing here reveals a live code — only its salted hash is stored — but the
    attempt counts and timestamps are useful when investigating a suspected
    account-takeover attempt. Editing would only ever corrupt the audit trail.
    """

    list_display = ["user", "purpose", "attempts", "created_at", "expires_at", "consumed_at"]
    list_filter = ["purpose", "created_at"]
    search_fields = ["user__username", "user__email"]
    readonly_fields = [
        "user", "purpose", "code_hash", "attempts",
        "created_at", "expires_at", "consumed_at",
    ]

    def has_add_permission(self, request):
        return False  # codes only ever originate from the auth flows


@admin.register(EmailVerification)
class EmailVerificationAdmin(admin.ModelAdmin):
    list_display = ["user", "email", "verified_at"]
    search_fields = ["user__username", "email"]
    readonly_fields = ["user", "email", "verified_at"]

    def has_add_permission(self, request):
        return False  # set by the verify endpoint, not by hand


admin.site.register(Bookmark)
admin.site.register(Annotation)
