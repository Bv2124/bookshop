"""Regression tests for the performance and security hardening round."""
import hashlib
import hmac
import io
from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.exceptions import MiddlewareNotUsed
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import RequestFactory, override_settings
from django.test.utils import CaptureQueriesContext
from PIL import Image
from rest_framework.exceptions import ValidationError
from rest_framework.test import APITestCase

from . import commerce, emails, publishing
from .admin_login import LockoutAdminAuthenticationForm
from .middleware import ForwardedForDiagnosticMiddleware
from .models import (
    Author, Book, Collection, CollectionItem, CollectionPurchase, EarningEntry, EmailOTP,
    Payment, Payout, Publisher, Purchase,
)
from .publisher_serializers import PublisherBookSerializer, PublisherProfileSerializer
from .serializers import BookWriteSerializer, CollectionWriteSerializer, SafeImageField

User = get_user_model()


class Base(APITestCase):
    def setUp(self):
        cache.clear()
        self.alice = User.objects.create_user(
            "alice", email="alice@example.com", password="alicepass123!"
        )
        self.author = Author.objects.create(name="A. Writer")
        self.book = Book.objects.create(
            title="Paid", author=self.author, price=Decimal("100"), published=date.today()
        )


@override_settings(RAZORPAY_KEY_ID="test_id", RAZORPAY_KEY_SECRET="test_secret")
class RefundReplayTests(Base):
    def setUp(self):
        super().setUp()
        self.payment = Payment.objects.create(
            user=self.alice, kind=Payment.Kind.BOOK, book=self.book, amount=Decimal("100"),
            currency="INR", gateway=Payment.Gateway.RAZORPAY, gateway_order_id="order_x",
        )
        signature = hmac.new(b"test_secret", b"order_x|pay_x", hashlib.sha256).hexdigest()
        self.body = {
            "razorpay_order_id": "order_x",
            "razorpay_payment_id": "pay_x",
            "razorpay_signature": signature,
        }
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.verify().status_code, 200)
        self.payment.refresh_from_db()
        commerce.mark_refunded(self.payment, refunded_paise=10000)

    def verify(self, **extra):
        return self.client.post("/api/payments/verify/", {**self.body, **extra}, format="json")

    def assert_still_refunded(self):
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.status, Payment.Status.REFUNDED)
        self.assertFalse(Purchase.objects.filter(user=self.alice, book=self.book).exists())

    def test_replayed_verify_does_not_restore_access(self):
        self.assertEqual(self.verify().status_code, 400)
        self.assert_still_refunded()

    def test_bad_signature_then_replay_does_not_restore_access(self):
        self.verify(razorpay_signature="nope")
        self.verify()
        self.assert_still_refunded()

    def test_late_capture_does_not_restore_access(self):
        commerce.complete_payment(self.payment, gateway_payment_id="pay_x")
        self.assert_still_refunded()


@override_settings(OTP_MAX_ATTEMPTS=5, OTP_DAILY_MAX_FAILURES=20)
class OtpDailyCapTests(Base):
    def test_new_codes_do_not_reset_the_daily_cap(self):
        purpose = EmailOTP.Purpose.RESET
        for _ in range(4):
            emails.issue(self.alice, purpose)
            for _ in range(5):
                emails.verify(self.alice, purpose, "wrong!")
        code = emails.issue(self.alice, purpose)
        ok, reason = emails.verify(self.alice, purpose, code)
        self.assertFalse(ok)
        self.assertIn("tomorrow", reason)

    def test_a_few_mistakes_still_allow_the_right_code(self):
        purpose = EmailOTP.Purpose.RESET
        emails.issue(self.alice, purpose)
        emails.verify(self.alice, purpose, "wrong!")
        code = emails.issue(self.alice, purpose)
        self.assertTrue(emails.verify(self.alice, purpose, code)[0])


class ImageFormatTests(Base):
    """Only web image formats may reach Pillow, whatever the file is called."""

    def upload(self, image_format):
        buffer = io.BytesIO()
        Image.new("RGB", (4, 4)).save(buffer, image_format)
        return SimpleUploadedFile("logo.jpg", buffer.getvalue())

    def field_accepts(self, image_format):
        try:
            SafeImageField().run_validation(self.upload(image_format))
        except ValidationError:
            return False
        return True

    def test_web_formats_are_accepted(self):
        for image_format in ("JPEG", "PNG", "GIF", "WEBP"):
            self.assertTrue(self.field_accepts(image_format), image_format)

    def test_other_formats_are_refused(self):
        for image_format in ("TIFF", "BMP", "PPM"):
            self.assertFalse(self.field_accepts(image_format), image_format)

    def test_every_image_upload_field_is_guarded(self):
        for serializer, names in (
            (BookWriteSerializer, ["cover_image"]),
            (CollectionWriteSerializer, ["cover_image", "promo_image"]),
            (PublisherBookSerializer, ["cover_image"]),
            (PublisherProfileSerializer, ["logo"]),
        ):
            for name in names:
                self.assertIsInstance(serializer().fields[name], SafeImageField, name)


@override_settings(LOGIN_MAX_FAILURES=3)
class AdminLoginLockoutTests(Base):
    def attempt(self, password):
        User.objects.filter(pk=self.alice.pk).update(is_staff=True)
        form = LockoutAdminAuthenticationForm(data={"username": "alice", "password": password})
        return form.is_valid()

    def test_correct_password_is_refused_after_too_many_failures(self):
        for _ in range(3):
            self.assertFalse(self.attempt("wrong"))
        self.assertFalse(self.attempt("alicepass123!"))

    def test_success_clears_the_count(self):
        self.attempt("wrong")
        self.assertTrue(self.attempt("alicepass123!"))


class CollectionDraftTests(Base):
    def setUp(self):
        super().setUp()
        self.draft = Book.objects.create(
            title="Draft", author=self.author, price=Decimal("5"),
            published=date.today(), is_published=False,
        )
        self.collection = Collection.objects.create(title="C", slug="c", price=Decimal("10"))
        CollectionItem.objects.create(collection=self.collection, book=self.book)
        CollectionItem.objects.create(collection=self.collection, book=self.draft, position=1)

    def seen(self):
        data = self.client.get("/api/collections/c/").data
        return [b["title"] for b in data["books"]], data["book_count"]

    def test_visitors_do_not_see_drafts(self):
        self.assertEqual(self.seen(), (["Paid"], 1))
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.seen(), (["Paid"], 1))

    def test_buyers_of_the_collection_still_see_everything_they_bought(self):
        CollectionPurchase.objects.create(user=self.alice, collection=self.collection, price_paid=10)
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.seen(), (["Paid", "Draft"], 2))


class QueryCountTests(Base):
    def test_order_history_queries_do_not_grow_with_orders(self):
        self.client.force_authenticate(self.alice)

        def add(n):
            for i in range(n):
                book = Book.objects.create(
                    title=f"B{Book.objects.count()}", author=self.author,
                    price=Decimal("1"), published=date.today(),
                )
                Payment.objects.create(
                    user=self.alice, kind=Payment.Kind.BOOK, book=book, amount=1,
                    gateway_order_id=f"o{book.pk}",
                )

        def queries():
            with CaptureQueriesContext(connection) as ctx:
                self.assertEqual(self.client.get("/api/payments/").status_code, 200)
            return len(ctx)

        add(2)
        few = queries()
        add(8)
        self.assertEqual(queries(), few)

    def test_publisher_report_queries_and_totals(self):
        def add(name):
            user = User.objects.create_user(name, password="x-long-password-1")
            publisher = Publisher.objects.create(user=user, display_name=name)
            for net in (40, 60):
                EarningEntry.objects.create(
                    publisher=publisher, kind=EarningEntry.Kind.SALE, book_title="t",
                    gross=net, commission_percent=0, commission=0, net=net,
                    payment=Payment.objects.create(
                        user=self.alice, kind=Payment.Kind.BOOK, book=self.book,
                        amount=net, gateway_order_id=f"{name}{net}",
                    ),
                )
            Payout.objects.create(publisher=publisher, amount=30, reference="r")

        def run():
            with CaptureQueriesContext(connection) as ctx:
                report = publishing.platform_report()
            return report, len(ctx)

        add("one")
        _, few = run()
        add("two")
        add("three")
        report, many = run()
        self.assertEqual(many, few)
        self.assertEqual(report["rows"][0]["sales"], 2)
        self.assertEqual(report["rows"][0]["paid_out"], "30.00")
        self.assertEqual(report["totals"]["gross"], "300.00")

    def test_names_only_author_list(self):
        response = self.client.get("/api/authors/?fields=name")
        self.assertEqual(
            response.data["results"], [{"id": self.author.id, "name": "A. Writer", "bio": ""}]
        )


class ForwardedForDiagnosticTests(Base):
    def test_off_by_default(self):
        with self.assertRaises(MiddlewareNotUsed):
            ForwardedForDiagnosticMiddleware(lambda request: None)

    @override_settings(LOG_FORWARDED_FOR=True)
    def test_logs_only_a_few_requests(self):
        middleware = ForwardedForDiagnosticMiddleware(lambda request: None)
        request = RequestFactory().get("/api/books/", HTTP_X_FORWARDED_FOR="1.1.1.1, 2.2.2.2")
        with self.assertLogs("store.config", "WARNING") as logs:
            for _ in range(30):
                middleware(request)
        self.assertEqual(len(logs.output), 20)
