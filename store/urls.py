from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .feature_views import (
    BookCertificateView,
    BookPreviewView,
    BookSampleView,
    EventView,
    FunnelView,
    GoogleLoginView,
    MyCertificatesView,
    PromoValidateView,
    PublicCertificateView,
    SitemapDataView,
    WishlistItemView,
    WishlistView,
    auth_config,
    category_list,
    my_streak,
    unsubscribe,
)
from .publisher_views import (
    AdminBookSubmissionViewSet,
    AdminPublisherReportView,
    AdminPublisherViewSet,
    PublicPublisherViewSet,
    PublisherApplyView,
    PublisherBookViewSet,
    PublisherEarningsView,
    PublisherMeView,
    PublisherPayoutsView,
    PublisherSalesReportView,
    PublisherSummaryView,
)
from .system_views import AdminSystemStatusView, AdminTestEmailView
from .views import (
    AdminStatsView,
    AdminUserViewSet,
    AnnotationViewSet,
    AuthorViewSet,
    BookmarkViewSet,
    BookViewSet,
    CheckoutView,
    CollectionViewSet,
    LibraryView,
    OfflineManifestView,
    LoginView,
    PaymentDetailView,
    PaymentHistoryView,
    RazorpayWebhookView,
    ReviewViewSet,
    VerifyPaymentView,
    YouTubeImportView,
    YouTubeInfoView,
    change_password,
    confirm_password_reset,
    confirm_signup,
    payment_config,
    resend_signup_code,
    logout,
    me,
    register,
    request_password_reset,
    send_email_code,
    verify_email,
)

router = DefaultRouter()
router.register(r"authors", AuthorViewSet, basename="author")
router.register(r"books", BookViewSet, basename="book")
router.register(r"collections", CollectionViewSet, basename="collection")
router.register(r"bookmarks", BookmarkViewSet, basename="bookmark")
router.register(r"annotations", AnnotationViewSet, basename="annotation")
router.register(r"reviews", ReviewViewSet, basename="review")
router.register(r"admin/users", AdminUserViewSet, basename="admin-user")
router.register(r"admin/publishers", AdminPublisherViewSet, basename="admin-publisher")
router.register(
    r"admin/book-submissions", AdminBookSubmissionViewSet, basename="admin-book-submission"
)
router.register(r"publishers", PublicPublisherViewSet, basename="publisher-public")
router.register(r"publisher/books", PublisherBookViewSet, basename="publisher-book")

urlpatterns = [
    # Auth
    path("auth/register/", register, name="register"),
    path("auth/login/", LoginView.as_view(), name="login"),
    path("auth/me/", me, name="me"),
    path("auth/logout/", logout, name="logout"),
    # Signup confirmation (unauthenticated: there is no token until the code is entered)
    path("auth/email/confirm/", confirm_signup, name="email-confirm"),
    path("auth/email/resend/", resend_signup_code, name="email-resend"),
    # Email verification (signed in)
    path("auth/email/send-code/", send_email_code, name="email-send-code"),
    path("auth/email/verify/", verify_email, name="email-verify"),
    # Password reset (forgotten password — unauthenticated)
    path("auth/password/reset/", request_password_reset, name="password-reset"),
    path(
        "auth/password/reset/confirm/",
        confirm_password_reset,
        name="password-reset-confirm",
    ),
    # Password change (signed in)
    path("auth/password/change/", change_password, name="password-change"),
    # Google sign-in (404 unless GOOGLE_CLIENT_ID is set) + public auth options
    path("auth/config/", auth_config, name="auth-config"),
    path("auth/google/", GoogleLoginView.as_view(), name="auth-google"),
    # Library
    path("library/", LibraryView.as_view(), name="library"),
    path(
        "library/offline-manifest/",
        OfflineManifestView.as_view(),
        name="library-offline-manifest",
    ),
    # Payments (Razorpay). See store/views.py "Payments" section.
    path("payments/", PaymentHistoryView.as_view(), name="payment-history"),
    path("payments/<int:pk>/", PaymentDetailView.as_view(), name="payment-detail"),
    path("payments/config/", payment_config, name="payment-config"),
    path("payments/checkout/", CheckoutView.as_view(), name="payment-checkout"),
    path("payments/verify/", VerifyPaymentView.as_view(), name="payment-verify"),
    path(
        "payments/webhook/razorpay/",
        RazorpayWebhookView.as_view(),
        name="payment-webhook-razorpay",
    ),
    # Publishers (marketplace sellers)
    path("publisher/apply/", PublisherApplyView.as_view(), name="publisher-apply"),
    path("publisher/me/", PublisherMeView.as_view(), name="publisher-me"),
    path("publisher/summary/", PublisherSummaryView.as_view(), name="publisher-summary"),
    path("publisher/earnings/", PublisherEarningsView.as_view(), name="publisher-earnings"),
    path("publisher/payouts/", PublisherPayoutsView.as_view(), name="publisher-payouts"),
    path(
        "publisher/reports/sales/",
        PublisherSalesReportView.as_view(),
        name="publisher-sales-report",
    ),
    path(
        "admin/reports/publishers/",
        AdminPublisherReportView.as_view(),
        name="admin-publisher-report",
    ),
    # Product features (store/feature_views.py)
    path("categories/", category_list, name="category-list"),
    path("wishlist/", WishlistView.as_view(), name="wishlist"),
    path("wishlist/<int:book_id>/", WishlistItemView.as_view(), name="wishlist-item"),
    path("books/<int:pk>/sample/", BookSampleView.as_view(), name="book-sample"),
    path("books/<int:pk>/preview/<str:kind>/", BookPreviewView.as_view(), name="book-preview"),
    path("books/<int:pk>/certificate/", BookCertificateView.as_view(), name="book-certificate"),
    path("certificates/<str:code>/", PublicCertificateView.as_view(), name="certificate-public"),
    path("promo/validate/", PromoValidateView.as_view(), name="promo-validate"),
    path("me/streak/", my_streak, name="me-streak"),
    path("me/certificates/", MyCertificatesView.as_view(), name="my-certificates"),
    path("events/", EventView.as_view(), name="events"),
    path("admin/analytics/funnel/", FunnelView.as_view(), name="admin-analytics-funnel"),
    path("unsubscribe/", unsubscribe, name="unsubscribe"),
    path("sitemap-data/", SitemapDataView.as_view(), name="sitemap-data"),
    # Admin console
    path("admin/stats/", AdminStatsView.as_view(), name="admin-stats"),
    path("admin/system-status/", AdminSystemStatusView.as_view(), name="admin-system-status"),
    path("admin/system-status/test-email/", AdminTestEmailView.as_view(), name="admin-test-email"),
    path("admin/youtube-info/", YouTubeInfoView.as_view(), name="admin-youtube-info"),
    path("admin/import-youtube/", YouTubeImportView.as_view(), name="admin-import-youtube"),
    # Catalogue + reading aids (router):
    #   /books/, /books/{id}/, and custom actions:
    #     /books/{id}/purchase/  /books/{id}/progress/
    #     /books/{id}/file/      /books/{id}/audio/
    path("", include(router.urls)),
]
