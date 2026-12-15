from django.urls import include, path
from rest_framework.routers import DefaultRouter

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
    LoginView,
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
    # Library
    path("library/", LibraryView.as_view(), name="library"),
    # Payments (Razorpay). See store/views.py "Payments" section.
    path("payments/", PaymentHistoryView.as_view(), name="payment-history"),
    path("payments/config/", payment_config, name="payment-config"),
    path("payments/checkout/", CheckoutView.as_view(), name="payment-checkout"),
    path("payments/verify/", VerifyPaymentView.as_view(), name="payment-verify"),
    path(
        "payments/webhook/razorpay/",
        RazorpayWebhookView.as_view(),
        name="payment-webhook-razorpay",
    ),
    # Admin console
    path("admin/stats/", AdminStatsView.as_view(), name="admin-stats"),
    path("admin/youtube-info/", YouTubeInfoView.as_view(), name="admin-youtube-info"),
    path("admin/import-youtube/", YouTubeImportView.as_view(), name="admin-import-youtube"),
    # Catalogue + reading aids (router):
    #   /books/, /books/{id}/, and custom actions:
    #     /books/{id}/purchase/  /books/{id}/progress/
    #     /books/{id}/file/      /books/{id}/audio/
    path("", include(router.urls)),
]
