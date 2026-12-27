from django.contrib import admin
from django.db.models import Count, Q

from .models import (
    Annotation,
    AnalyticsEvent,
    Author,
    Book,
    BookChapter,
    BookLink,
    Bookmark,
    Category,
    Certificate,
    Collection,
    CollectionItem,
    CollectionPurchase,
    EmailOTP,
    EarningEntry,
    EmailVerification,
    Payment,
    Payout,
    PromoCode,
    PromoRedemption,
    Publisher,
    Purchase,
    Quiz,
    QuizChoice,
    QuizQuestion,
    ReadingActivity,
    ReadingProgress,
    Review,
    UserProfile,
    WishlistItem,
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


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ["name", "parent", "slug", "sort_order", "published_books"]
    list_editable = ["sort_order"]
    list_filter = ["parent"]
    search_fields = ["name", "slug"]
    prepopulated_fields = {"slug": ("name",)}

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        if db_field.name == "parent":
            # Only top-level categories can be parents (two levels at most).
            kwargs["queryset"] = Category.objects.filter(parent__isnull=True)
        return super().formfield_for_foreignkey(db_field, request, **kwargs)

    def get_queryset(self, request):
        return super().get_queryset(request).select_related("parent").annotate(
            _published=Count("books", filter=Q(books__is_published=True))
        )

    @admin.display(description="Published books", ordering="_published")
    def published_books(self, obj):
        return obj._published


@admin.register(Author)
class AuthorAdmin(admin.ModelAdmin):
    list_display = ["name"]
    search_fields = ["name"]


class BookLinkInline(admin.TabularInline):
    model = BookLink
    extra = 1


class BookChapterInline(admin.TabularInline):
    """Where each chapter starts: PDF page, audiobook second, video second."""

    model = BookChapter
    extra = 0
    fields = ["position", "title", "page", "audio_start", "video_start"]


@admin.register(Book)
class BookAdmin(admin.ModelAdmin):
    inlines = [BookChapterInline, BookLinkInline]
    filter_horizontal = ["related_books"]
    list_display = [
        "title",
        "author",
        "category",
        "price",
        "is_published",
        "has_pdf",
        "has_audio",
        "has_video",
    ]
    list_filter = ["is_published", "in_stock", "category", "author"]
    list_editable = ["price", "is_published"]
    search_fields = ["title", "author__name"]
    autocomplete_fields = ["author"]
    fieldsets = (
        ("Catalogue", {
            "fields": (
                "title", "author", "category", "description", "price", "in_stock",
                "published", "is_published", "sample_pages", "sample_start_page",
            )
        }),
        ("Keep learning", {
            "fields": ("related_books",),
            "description": "Books readers are pointed to next. External links are added below.",
        }),
        ("Media (upload here)", {
            "fields": (
                "cover_image", "pdf_file", "audio_file", "video_file", "video_url",
                "audio_duration", "video_duration", "page_count",
            ),
            "description": (
                "'Sample pages' is how many opening pages anyone can read free "
                "(0 = no sample; never the whole book). Cover images are public. PDFs, audiobooks, and videos are stored "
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
        "id", "user", "kind", "amount", "promo_code", "currency",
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
        "promo", "promo_code", "discount_amount", "reminder_sent_at",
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


class QuizChoiceInline(admin.TabularInline):
    model = QuizChoice
    extra = 4


@admin.register(QuizQuestion)
class QuizQuestionAdmin(admin.ModelAdmin):
    list_display = ["text", "quiz", "chapter", "position"]
    list_filter = ["quiz"]

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        # Only the quiz's own book's chapters make sense; the full list is still
        # shown when adding (no quiz picked yet).
        if db_field.name == "chapter":
            obj_id = request.resolver_match.kwargs.get("object_id") if request.resolver_match else None
            if obj_id:
                question = QuizQuestion.objects.filter(pk=obj_id).select_related("quiz").first()
                if question:
                    kwargs["queryset"] = BookChapter.objects.filter(book_id=question.quiz.book_id)
        return super().formfield_for_foreignkey(db_field, request, **kwargs)
    inlines = [QuizChoiceInline]


class QuizQuestionInline(admin.TabularInline):
    model = QuizQuestion
    extra = 0
    fields = ["position", "text", "chapter", "explanation"]
    show_change_link = True  # open a question to edit its choices


@admin.register(Quiz)
class QuizAdmin(admin.ModelAdmin):
    list_display = ["__str__", "book", "pass_percent"]
    autocomplete_fields = ["book"]
    inlines = [QuizQuestionInline]


@admin.register(WishlistItem)
class WishlistItemAdmin(admin.ModelAdmin):
    list_display = ["user", "book", "created_at"]
    search_fields = ["user__username", "book__title"]
    autocomplete_fields = ["user", "book"]


class PromoRedemptionInline(admin.TabularInline):
    model = PromoRedemption
    extra = 0
    can_delete = False
    readonly_fields = ["user", "payment", "amount_discounted", "created_at"]

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(PromoCode)
class PromoCodeAdmin(admin.ModelAdmin):
    list_display = [
        "code", "discount", "active", "valid_from", "valid_until",
        "redemption_count", "max_redemptions", "per_user_limit", "applies_to",
    ]
    list_filter = ["active", "applies_to"]
    list_editable = ["active"]
    search_fields = ["code"]
    autocomplete_fields = ["book", "collection"]
    inlines = [PromoRedemptionInline]

    def get_queryset(self, request):
        return super().get_queryset(request).annotate(_used=Count("redemptions"))

    @admin.display(description="Discount")
    def discount(self, obj):
        return obj.description

    @admin.display(description="Used", ordering="_used")
    def redemption_count(self, obj):
        return obj._used


@admin.register(PromoRedemption)
class PromoRedemptionAdmin(_ReadOnlyLedger):
    list_display = ["promo", "user", "payment", "amount_discounted", "created_at"]
    search_fields = ["promo__code", "user__username"]


@admin.register(Certificate)
class CertificateAdmin(admin.ModelAdmin):
    list_display = ["code", "user", "book", "score", "created_at"]
    search_fields = ["code", "user__username", "book__title"]
    readonly_fields = ["code", "user", "book", "attempt", "score", "created_at"]

    def has_add_permission(self, request):
        return False  # only earned by passing the quiz


@admin.register(ReadingActivity)
class ReadingActivityAdmin(admin.ModelAdmin):
    list_display = ["user", "date", "events"]
    list_filter = ["date"]
    search_fields = ["user__username"]


@admin.register(AnalyticsEvent)
class AnalyticsEventAdmin(admin.ModelAdmin):
    list_display = ["name", "user", "path", "created_at"]
    list_filter = ["name", "created_at"]
    search_fields = ["path", "session"]
    readonly_fields = ["name", "user", "session", "props", "path", "created_at"]

    def has_add_permission(self, request):
        return False


@admin.register(UserProfile)
class UserProfileAdmin(admin.ModelAdmin):
    list_display = ["user", "marketing_opt_in", "last_engagement_email_at"]
    list_filter = ["marketing_opt_in"]
    search_fields = ["user__username", "user__email"]
    autocomplete_fields = ["user"]
