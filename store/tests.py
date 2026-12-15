"""API test suite for the critical paths: auth, payments/ownership, protected
media, progress, reviews. Run with:  python manage.py test
"""
import hashlib
import hmac
import json
import os
import shutil
import tempfile
from datetime import date, timedelta
from decimal import Decimal
from io import BytesIO
from unittest.mock import patch

from django.core.management import call_command
from django.utils import timezone
from PIL import Image

from store import covers

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.db import connection
from django.test import override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from . import payments
from .models import (
    Author,
    Book,
    Collection,
    CollectionItem,
    CollectionPurchase,
    Payment,
    Purchase,
    Review,
)

User = get_user_model()

PDF_BYTES = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"

# Fake Razorpay credentials used to exercise the LIVE flow without touching the
# network (the single HTTP boundary, payments._post, is patched in those tests).
RZP_KEYS = {
    "RAZORPAY_KEY_ID": "rzp_test_fake",
    "RAZORPAY_KEY_SECRET": "secret_fake_123",
    "RAZORPAY_WEBHOOK_SECRET": "whsec_fake_123",
}


class BaseAPITest(APITestCase):
    """Shared fixtures. Uploads (covers, PDFs) go to a throw-away temp directory
    so a test run never writes into the repo's real media/ and protected_media/
    (ProtectedStorage reads PROTECTED_MEDIA_ROOT lazily, so the override works)."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls._media_tmp = tempfile.mkdtemp(prefix="bookshop-test-")
        cls._media_override = override_settings(
            MEDIA_ROOT=os.path.join(cls._media_tmp, "media"),
            PROTECTED_MEDIA_ROOT=os.path.join(cls._media_tmp, "protected"),
        )
        cls._media_override.enable()

    @classmethod
    def tearDownClass(cls):
        cls._media_override.disable()
        shutil.rmtree(cls._media_tmp, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        # Reset DRF's throttle counters (stored in the cache) between tests so
        # one test's requests can't trip another's rate limit.
        cache.clear()
        self.staff = User.objects.create_user("admin", password="adminpass123!", is_staff=True)
        self.alice = User.objects.create_user("alice", password="alicepass123!")
        self.bob = User.objects.create_user("bob", password="bobpass123!")
        self.author = Author.objects.create(name="Test Author")

        self.book = Book.objects.create(
            title="Owned Title", price="9.99", published=date(2024, 1, 1),
            author=self.author, is_published=True,
        )
        self.book.pdf_file.save("t.pdf", ContentFile(PDF_BYTES), save=True)

        self.video_book = Book.objects.create(
            title="Video Title", price="3.99", published=date(2024, 1, 1),
            author=self.author, is_published=True,
            video_url="https://example.com/sample.mp4",
        )
        self.draft = Book.objects.create(
            title="Draft Title", price="1.00", published=date(2024, 1, 1),
            author=self.author, is_published=False,
        )

    def auth(self, user):
        token, _ = Token.objects.get_or_create(user=user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def logout(self):
        self.client.credentials()


class AuthTests(BaseAPITest):
    def test_register_asks_for_verification_instead_of_issuing_a_token(self):
        r = self.client.post("/api/auth/register/", {
            "username": "newbie", "email": "n@e.com", "password": "Str0ngPass!42",
        }, format="json")
        self.assertEqual(r.status_code, status.HTTP_201_CREATED)
        self.assertNotIn("token", r.data)
        self.assertTrue(r.data["verification_required"])
        self.assertEqual(r.data["username"], "newbie")
        # The full code-entry flow is covered in tests_flows.SignupVerificationTests.

    def test_register_rejects_weak_password(self):
        r = self.client.post("/api/auth/register/", {
            "username": "weakling", "email": "", "password": "123",
        }, format="json")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)

    def test_register_rejects_duplicate_username(self):
        r = self.client.post("/api/auth/register/", {
            "username": "alice", "email": "", "password": "Str0ngPass!42",
        }, format="json")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)

    def test_login_and_me(self):
        r = self.client.post("/api/auth/login/",
                             {"username": "alice", "password": "alicepass123!"}, format="json")
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {r.data['token']}")
        me = self.client.get("/api/auth/me/")
        self.assertEqual(me.data["username"], "alice")

    def test_me_requires_auth(self):
        self.assertEqual(self.client.get("/api/auth/me/").status_code, status.HTTP_401_UNAUTHORIZED)


class CatalogTests(BaseAPITest):
    def test_anonymous_sees_only_published(self):
        r = self.client.get("/api/books/")
        titles = [b["title"] for b in r.data["results"]]
        self.assertIn("Owned Title", titles)
        self.assertNotIn("Draft Title", titles)

    def test_staff_sees_drafts(self):
        self.auth(self.staff)
        titles = [b["title"] for b in self.client.get("/api/books/").data["results"]]
        self.assertIn("Draft Title", titles)

    def test_non_staff_cannot_create_book(self):
        self.auth(self.alice)
        r = self.client.post("/api/books/", {
            "title": "Hack", "price": "1.00", "published": "2024-01-01", "author": self.author.id,
        }, format="json")
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)

    def test_is_owned_flag(self):
        self.auth(self.alice)
        self.assertFalse(self.client.get(f"/api/books/{self.book.id}/").data["is_owned"])
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.assertTrue(self.client.get(f"/api/books/{self.book.id}/").data["is_owned"])


class PaymentUnitTests(BaseAPITest):
    """Pure-function tests for the gateway helpers (no HTTP)."""

    def test_to_paise_rounds_correctly(self):
        self.assertEqual(payments.to_paise("199.00"), 19900)
        self.assertEqual(payments.to_paise("0.01"), 1)
        self.assertEqual(payments.to_paise("199.005"), 19901)  # half-up

    @override_settings(**RZP_KEYS)
    def test_signature_verification(self):
        secret = RZP_KEYS["RAZORPAY_KEY_SECRET"]
        order_id, payment_id = "order_abc", "pay_xyz"
        good = hmac.new(
            secret.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256
        ).hexdigest()
        self.assertTrue(
            payments.verify_payment_signature(order_id, payment_id, good)
        )
        self.assertFalse(
            payments.verify_payment_signature(order_id, payment_id, "deadbeef")
        )

    def test_gateway_not_configured_by_default(self):
        # No keys, and tests run with DEBUG off -> dev checkout stays OFF (it
        # fails closed; see tests_flows.FailClosedCheckoutTests).
        self.assertFalse(payments.gateway_configured())
        self.assertFalse(payments.dev_checkout_allowed())

    @override_settings(DEBUG=True)
    def test_dev_checkout_enabled_in_debug_without_keys(self):
        self.assertTrue(payments.dev_checkout_allowed())


@override_settings(PAYMENTS_DEV_CHECKOUT=True)
class DevCheckoutTests(BaseAPITest):
    """The developer (no-gateway) flow used in local dev / tests."""

    def test_checkout_requires_auth(self):
        r = self.client.post(
            "/api/payments/checkout/",
            {"item_type": "book", "book_id": self.book.id},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_401_UNAUTHORIZED)

    def _dev_buy_book(self, book):
        co = self.client.post(
            "/api/payments/checkout/",
            {"item_type": "book", "book_id": book.id},
            format="json",
        )
        self.assertEqual(co.status_code, status.HTTP_201_CREATED, co.data)
        self.assertEqual(co.data["provider"], "dev")
        return self.client.post(
            "/api/payments/verify/",
            {"order_id": co.data["order_id"], "dev": True},
            format="json",
        )

    def test_dev_checkout_grants_ownership_and_appears_in_library(self):
        self.auth(self.alice)
        verify = self._dev_buy_book(self.book)
        self.assertEqual(verify.status_code, status.HTTP_200_OK, verify.data)
        self.assertEqual(verify.data["payment"]["status"], "paid")
        lib = self.client.get("/api/library/")
        self.assertEqual([e["book"]["id"] for e in lib.data], [self.book.id])
        # A real Payment row was recorded.
        self.assertTrue(
            Payment.objects.filter(
                user=self.alice, book=self.book, status="paid"
            ).exists()
        )

    def test_checkout_blocks_item_already_owned(self):
        self.auth(self.alice)
        self._dev_buy_book(self.book)
        again = self.client.post(
            "/api/payments/checkout/",
            {"item_type": "book", "book_id": self.book.id},
            format="json",
        )
        self.assertEqual(again.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(again.data["code"], "owned")

    def test_verify_is_idempotent(self):
        self.auth(self.alice)
        co = self.client.post(
            "/api/payments/checkout/",
            {"item_type": "book", "book_id": self.book.id},
            format="json",
        )
        order_id = co.data["order_id"]
        first = self.client.post(
            "/api/payments/verify/", {"order_id": order_id, "dev": True}, format="json"
        )
        second = self.client.post(
            "/api/payments/verify/", {"order_id": order_id, "dev": True}, format="json"
        )
        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.assertEqual(second.status_code, status.HTTP_200_OK)
        # Exactly one ownership row despite two verifies.
        self.assertEqual(
            Purchase.objects.filter(user=self.alice, book=self.book).count(), 1
        )

    def test_user_cannot_verify_another_users_payment(self):
        self.auth(self.alice)
        co = self.client.post(
            "/api/payments/checkout/",
            {"item_type": "book", "book_id": self.book.id},
            format="json",
        )
        order_id = co.data["order_id"]
        self.auth(self.bob)  # bob tries to confirm alice's order
        r = self.client.post(
            "/api/payments/verify/", {"order_id": order_id, "dev": True}, format="json"
        )
        self.assertEqual(r.status_code, status.HTTP_404_NOT_FOUND)

    def test_collection_checkout_grants_all_books(self):
        collection = Collection.objects.create(
            title="Paid Bundle", price="500.00", is_open=False, is_published=True
        )
        CollectionItem.objects.create(collection=collection, book=self.book, position=0)
        CollectionItem.objects.create(
            collection=collection, book=self.video_book, position=1
        )
        self.auth(self.alice)
        co = self.client.post(
            "/api/payments/checkout/",
            {"item_type": "collection", "collection_slug": collection.slug},
            format="json",
        )
        self.assertEqual(co.status_code, status.HTTP_201_CREATED, co.data)
        verify = self.client.post(
            "/api/payments/verify/",
            {"order_id": co.data["order_id"], "dev": True},
            format="json",
        )
        self.assertEqual(verify.status_code, status.HTTP_200_OK)
        self.assertTrue(
            CollectionPurchase.objects.filter(
                user=self.alice, collection=collection
            ).exists()
        )
        lib_ids = {e["book"]["id"] for e in self.client.get("/api/library/").data}
        self.assertEqual(lib_ids, {self.book.id, self.video_book.id})


@override_settings(**RZP_KEYS)
class LiveRazorpayTests(BaseAPITest):
    """The live flow, with the single HTTP boundary (payments._post) mocked so
    no network call is made."""

    def _checkout_book(self):
        with patch.object(
            payments, "_post", return_value={"id": "order_live_1"}
        ) as mocked:
            co = self.client.post(
                "/api/payments/checkout/",
                {"item_type": "book", "book_id": self.book.id},
                format="json",
            )
        mocked.assert_called_once()
        return co

    def test_checkout_returns_razorpay_config(self):
        self.auth(self.alice)
        co = self._checkout_book()
        self.assertEqual(co.status_code, status.HTTP_201_CREATED, co.data)
        self.assertEqual(co.data["provider"], "razorpay")
        self.assertEqual(co.data["key_id"], RZP_KEYS["RAZORPAY_KEY_ID"])
        self.assertEqual(co.data["order_id"], "order_live_1")
        self.assertEqual(co.data["amount"], 999)  # 9.99 INR -> paise

    def test_verify_with_valid_signature_grants_access(self):
        self.auth(self.alice)
        self._checkout_book()
        order_id, payment_id = "order_live_1", "pay_live_1"
        signature = hmac.new(
            RZP_KEYS["RAZORPAY_KEY_SECRET"].encode(),
            f"{order_id}|{payment_id}".encode(),
            hashlib.sha256,
        ).hexdigest()
        r = self.client.post(
            "/api/payments/verify/",
            {
                "razorpay_order_id": order_id,
                "razorpay_payment_id": payment_id,
                "razorpay_signature": signature,
            },
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        self.assertTrue(Purchase.objects.filter(user=self.alice, book=self.book).exists())

    def test_verify_with_bad_signature_is_rejected(self):
        self.auth(self.alice)
        self._checkout_book()
        r = self.client.post(
            "/api/payments/verify/",
            {
                "razorpay_order_id": "order_live_1",
                "razorpay_payment_id": "pay_live_1",
                "razorpay_signature": "forged",
            },
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Purchase.objects.filter(user=self.alice, book=self.book).exists())

    def test_dev_verify_cannot_bypass_live_payment(self):
        # With real keys configured, checkout creates a razorpay payment, so a
        # "dev: true" verify can't shortcut it — it fails the signature check and
        # grants nothing.
        self.auth(self.alice)
        self._checkout_book()
        r = self.client.post(
            "/api/payments/verify/",
            {"order_id": "order_live_1", "dev": True},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(
            Purchase.objects.filter(user=self.alice, book=self.book).exists()
        )


@override_settings(**RZP_KEYS)
class WebhookTests(BaseAPITest):
    def _payment(self):
        return Payment.objects.create(
            user=self.alice,
            kind=Payment.Kind.BOOK,
            book=self.book,
            amount="9.99",
            currency="INR",
            gateway=Payment.Gateway.RAZORPAY,
            gateway_order_id="order_wh_1",
        )

    def _signed_post(self, body: dict, secret: str):
        raw = json.dumps(body)
        signature = hmac.new(
            secret.encode(), raw.encode(), hashlib.sha256
        ).hexdigest()
        return self.client.post(
            "/api/payments/webhook/razorpay/",
            data=raw,
            content_type="application/json",
            HTTP_X_RAZORPAY_SIGNATURE=signature,
        )

    def test_valid_webhook_grants_access(self):
        self._payment()
        body = {
            "event": "payment.captured",
            "payload": {
                "payment": {
                    "entity": {"id": "pay_wh_1", "order_id": "order_wh_1"}
                }
            },
        }
        r = self._signed_post(body, RZP_KEYS["RAZORPAY_WEBHOOK_SECRET"])
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.assertTrue(Purchase.objects.filter(user=self.alice, book=self.book).exists())

    def test_webhook_with_bad_signature_rejected(self):
        self._payment()
        body = {"event": "payment.captured", "payload": {}}
        r = self._signed_post(body, "wrong_secret")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Purchase.objects.filter(user=self.alice, book=self.book).exists())

    def test_webhook_amount_mismatch_does_not_grant(self):
        # A correctly-signed event whose amount doesn't match the recorded
        # Payment must NOT grant ownership (audit M4). The book costs 9.99
        # (=999 paise); the webhook claims 1 paise.
        self._payment()
        body = {
            "event": "payment.captured",
            "payload": {
                "payment": {
                    "entity": {
                        "id": "pay_wh_bad",
                        "order_id": "order_wh_1",
                        "amount": 1,
                        "currency": "INR",
                    }
                }
            },
        }
        r = self._signed_post(body, RZP_KEYS["RAZORPAY_WEBHOOK_SECRET"])
        self.assertEqual(r.status_code, status.HTTP_200_OK)  # still ack the event
        self.assertFalse(
            Purchase.objects.filter(user=self.alice, book=self.book).exists()
        )
        payment = Payment.objects.get(gateway_order_id="order_wh_1")
        self.assertNotEqual(payment.status, Payment.Status.PAID)


class MediaAccessTests(BaseAPITest):
    def url(self, book, kind="file"):
        return f"/api/books/{book.id}/{kind}/"

    def test_pdf_denied_to_anonymous(self):
        self.assertEqual(self.client.get(self.url(self.book)).status_code, status.HTTP_403_FORBIDDEN)

    def test_pdf_denied_to_non_owner(self):
        self.auth(self.bob)
        self.assertEqual(self.client.get(self.url(self.book)).status_code, status.HTTP_403_FORBIDDEN)

    def test_pdf_served_to_owner_via_header(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)
        r = self.client.get(self.url(self.book))
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.assertEqual(r["Content-Type"], "application/pdf")

    def test_pdf_served_to_owner_via_media_ticket(self):
        """The query-param path now carries a short-lived scoped ticket, not the
        account token (audit H3)."""
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)
        issued = self.client.post(
            f"/api/books/{self.book.id}/media-ticket/", {"kind": "pdf"}, format="json"
        )
        self.assertEqual(issued.status_code, status.HTTP_200_OK)
        ticket = issued.data["ticket"]

        self.client.credentials()  # drop the header — the ticket must stand alone
        r = self.client.get(f"{self.url(self.book)}?ticket={ticket}")
        self.assertEqual(r.status_code, status.HTTP_200_OK)

    def test_raw_account_token_no_longer_unlocks_media(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        token, _ = Token.objects.get_or_create(user=self.alice)
        r = self.client.get(f"{self.url(self.book)}?token={token.key}")
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)

    def test_staff_can_preview_without_purchase(self):
        self.auth(self.staff)
        self.assertEqual(self.client.get(self.url(self.book)).status_code, status.HTTP_200_OK)

    def test_video_url_redirects_owner(self):
        Purchase.objects.create(user=self.alice, book=self.video_book, price_paid="3.99")
        self.auth(self.alice)
        r = self.client.get(self.url(self.video_book, "video"))
        self.assertEqual(r.status_code, status.HTTP_302_FOUND)
        self.assertEqual(r["Location"], "https://example.com/sample.mp4")

    def test_video_url_hidden_from_non_owner(self):
        self.auth(self.bob)
        self.assertEqual(self.client.get(f"/api/books/{self.video_book.id}/").data["video_url"], "")
        Purchase.objects.create(user=self.bob, book=self.video_book, price_paid="3.99")
        self.assertEqual(
            self.client.get(f"/api/books/{self.video_book.id}/").data["video_url"],
            "https://example.com/sample.mp4",
        )


class ProgressTests(BaseAPITest):
    def test_progress_requires_ownership(self):
        self.auth(self.bob)
        r = self.client.put(f"/api/books/{self.book.id}/progress/", {"last_page": 5}, format="json")
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)

    def test_progress_upsert(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)
        self.assertEqual(self.client.get(f"/api/books/{self.book.id}/progress/").data["last_page"], 1)
        r = self.client.put(f"/api/books/{self.book.id}/progress/",
                            {"last_page": 7, "percent": 35.0}, format="json")
        self.assertEqual(r.data["last_page"], 7)
        self.assertEqual(self.client.get(f"/api/books/{self.book.id}/progress/").data["percent"], 35.0)


class ReviewTests(BaseAPITest):
    def test_reviews_endpoint_returns_plain_list(self):
        # Regression guard: these sub-resources must NOT be paginated.
        Review.objects.create(user=self.alice, book=self.book, rating=5)
        r = self.client.get(f"/api/reviews/?book={self.book.id}")
        self.assertIsInstance(r.data, list)

    def test_review_requires_ownership(self):
        self.auth(self.bob)
        r = self.client.post("/api/reviews/", {"book": self.book.id, "rating": 5}, format="json")
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)

    def test_owner_can_review(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)
        r = self.client.post("/api/reviews/",
                            {"book": self.book.id, "rating": 4, "comment": "Good"}, format="json")
        self.assertEqual(r.status_code, status.HTTP_201_CREATED)


class BookmarkTests(BaseAPITest):
    def test_bookmarks_scoped_to_user_and_plain_list(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)
        self.client.post("/api/bookmarks/", {"book": self.book.id, "page": 3}, format="json")
        r = self.client.get(f"/api/bookmarks/?book={self.book.id}")
        self.assertIsInstance(r.data, list)
        self.assertEqual(len(r.data), 1)
        # Bob sees none of alice's bookmarks.
        self.auth(self.bob)
        self.assertEqual(len(self.client.get(f"/api/bookmarks/?book={self.book.id}").data), 0)

    def test_cannot_bookmark_unowned_book(self):
        self.auth(self.bob)
        r = self.client.post("/api/bookmarks/", {"book": self.book.id, "page": 3}, format="json")
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)


class Phase0HardeningTests(BaseAPITest):
    """Regression tests for the audit hardening pass (H3, M3, M4, L2, H1/H2)."""

    def test_catalogue_listing_has_no_n_plus_1(self):
        # The query count for /api/books/ must be constant regardless of how
        # many books are on the page (audit H3).
        self.auth(self.alice)
        with CaptureQueriesContext(connection) as first:
            r = self.client.get("/api/books/")
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        baseline = len(first.captured_queries)

        for i in range(6):
            Book.objects.create(
                title=f"Extra {i}", price="1.00", published=date(2024, 1, 1),
                author=self.author, is_published=True,
            )
        with CaptureQueriesContext(connection) as second:
            self.client.get("/api/books/")
        self.assertEqual(
            len(second.captured_queries), baseline,
            f"catalogue query count grew {baseline} -> {len(second.captured_queries)} "
            "with more books — N+1 regression",
        )

    def test_bulk_book_creation_is_capped(self):
        self.auth(self.staff)
        payload = {
            "books": [
                {"title": f"B{i}", "price": "1.00", "author_name": "A"}
                for i in range(501)
            ]
        }
        r = self.client.post("/api/books/bulk/", payload, format="json")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)

    def test_youtube_import_is_capped(self):
        # Over-limit request is rejected up front, before any network call.
        self.auth(self.staff)
        payload = {"urls": [f"https://youtu.be/{i:011d}" for i in range(51)]}
        r = self.client.post("/api/admin/import-youtube/", payload, format="json")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)

    def test_admin_revenue_counts_only_real_paid_payments(self):
        # A real (razorpay) PAID payment counts toward revenue; a no-charge dev
        # payment does not (audit L2).
        Payment.objects.create(
            user=self.alice, kind=Payment.Kind.BOOK, book=self.book,
            amount="9.99", currency="INR", gateway=Payment.Gateway.RAZORPAY,
            gateway_order_id="order_real_rev", status=Payment.Status.PAID,
        )
        Payment.objects.create(
            user=self.bob, kind=Payment.Kind.BOOK, book=self.book,
            amount="5.00", currency="INR", gateway=Payment.Gateway.DEV,
            gateway_order_id="order_dev_rev", status=Payment.Status.PAID,
        )
        self.auth(self.staff)
        r = self.client.get("/api/admin/stats/")
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(r.data["revenue"]), Decimal("9.99"))

    def test_protected_media_sets_hardening_headers(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)
        r = self.client.get(f"/api/books/{self.book.id}/file/")
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.assertEqual(r["Cache-Control"], "private, no-store")
        self.assertEqual(r["Referrer-Policy"], "no-referrer")
        self.assertEqual(r["X-Content-Type-Options"], "nosniff")


class CoverGenerationTests(BaseAPITest):
    """Regression tests for the cover generator (store/covers.py) + command."""

    def test_render_is_valid_image_at_3_4_ratio(self):
        data = covers.render_book_cover("A Test Title", "An Author", width=600, fmt="png").read()
        img = Image.open(BytesIO(data))
        img.load()  # forces a full decode — fails loudly on a corrupt image
        self.assertEqual(img.size, (600, 800))  # 3:4, matches the frontend card

    def test_render_is_deterministic(self):
        a = covers.render_book_cover("Same Title", "Same Author", width=400, fmt="png").read()
        b = covers.render_book_cover("Same Title", "Same Author", width=400, fmt="png").read()
        self.assertEqual(a, b)  # same input -> byte-identical cover, any run/host

    def test_palette_guarantees_white_title_contrast(self):
        # White title must clear WCAG AA (>=4.5:1) against the lightest pixel.
        for title in ["Dune", "Yellow Sun", "Bright Lime Zephyr", "Neon", "Sapiens"]:
            c0, _, _ = covers.theme_colors(title)
            self.assertGreaterEqual(covers._contrast((255, 255, 255), c0), 4.5)

    def test_seed_covers_command_fills_missing(self):
        self.assertFalse(bool(self.book.cover_image))  # none in setUp
        call_command("seed_covers", book=self.book.id, width=400)
        self.book.refresh_from_db()
        self.assertTrue(bool(self.book.cover_image))


class TokenExpiryTests(BaseAPITest):
    """Auth tokens expire (security review B5); login rotates a stale one."""

    def test_expired_token_rejected_then_login_rotates(self):
        token, _ = Token.objects.get_or_create(user=self.alice)
        old_key = token.key
        # Age the token well past TOKEN_TTL_SECONDS (default 30 days).
        Token.objects.filter(pk=token.pk).update(
            created=timezone.now() - timedelta(days=999)
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {old_key}")
        self.assertEqual(
            self.client.get("/api/auth/me/").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )
        self.assertFalse(Token.objects.filter(key=old_key).exists())  # dropped

        # Re-login issues a fresh, usable token (not the expired one).
        self.client.credentials()
        r = self.client.post(
            "/api/auth/login/",
            {"username": "alice", "password": "alicepass123!"},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        new_key = r.data["token"]
        self.assertNotEqual(new_key, old_key)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {new_key}")
        self.assertEqual(
            self.client.get("/api/auth/me/").status_code, status.HTTP_200_OK
        )

    def test_upload_validation_rejects_bad_type(self):
        # An admin uploading a disallowed file type is rejected (security D18).
        self.auth(self.staff)
        bad = ContentFile(b"not a pdf", name="malware.exe")
        r = self.client.post(
            "/api/books/",
            {"title": "X", "author_name": "A", "price": "1.00",
             "published": "2024-01-01", "pdf_file": bad},
            format="multipart",
        )
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("pdf_file", r.data)
