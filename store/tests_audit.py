"""Audit regression suite — companion to AUDIT.md (November 2026 review).

Every test here pins the correct behaviour for one finding in AUDIT.md (the
finding id leads the test's docstring) and now guards that fix against
regressions. Every finding covered here is fixed, so every test must pass.

Convention for future audits: wrap a test that pins a still-OPEN finding in
``known_bug(<id>)``. While the bug is open unittest reports it as an "expected
failure" (so ``manage.py test`` stays green); once the fix lands it reports an
"unexpected success" (which fails the run) -> delete the decorator. Run
``AUDIT_STRICT=1 python manage.py test store.tests_audit`` to see the raw
results of decorated tests while fixing.

Fixtures and media isolation (uploads go to a temp directory, finding OPS-2)
come from store.tests.BaseAPITest.
"""
import hashlib
import hmac
import io
import json
import logging
import os
import unittest
from datetime import date, timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.db import connection
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework import status
from rest_framework.authtoken.models import Token

from .access import user_can_read
from .models import (
    Author,
    Book,
    Collection,
    CollectionItem,
    CollectionPurchase,
    EmailVerification,
    Payment,
    Purchase,
    Review,
)
from .tests import PDF_BYTES, RZP_KEYS, BaseAPITest

User = get_user_model()

AUDIT_STRICT = os.environ.get("AUDIT_STRICT", "") == "1"


def known_bug(audit_id):
    """Mark a test that pins the correct behaviour for an OPEN AUDIT.md item."""

    def deco(fn):
        fn.__doc__ = f"[{audit_id}] {fn.__doc__ or ''}".strip()
        return fn if AUDIT_STRICT else unittest.expectedFailure(fn)

    return deco


class AuditBase(BaseAPITest):
    """store.tests.BaseAPITest fixtures plus audit-specific helpers."""

    def setUp(self):
        super().setUp()
        # Several tests deliberately provoke a 500; keep the traceback noise out
        # of the run output.
        self._req_logger = logging.getLogger("django.request")
        self._req_level = self._req_logger.level
        self._req_logger.setLevel(logging.CRITICAL)

    def tearDown(self):
        self._req_logger.setLevel(self._req_level)
        super().tearDown()

    def own(self, user, book):
        return Purchase.objects.create(user=user, book=book, price_paid=book.price)

    def allow_500(self):
        """Let the client return a 500 response instead of re-raising."""
        self.client.raise_request_exception = False


# ===========================================================================
# SEC — access control
# ===========================================================================

class ReviewPermissionTests(AuditBase):
    def _alice_review(self):
        self.own(self.alice, self.book)
        return Review.objects.create(user=self.alice, book=self.book, rating=4, comment="ok")

    def test_user_cannot_delete_another_users_review(self):
        """[SEC-1] DELETE /reviews/{id}/ is limited to the review's owner (no IDOR)."""
        review = self._alice_review()
        self.auth(self.bob)
        r = self.client.delete(f"/api/reviews/{review.id}/")
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(Review.objects.filter(pk=review.pk).exists())

    def test_user_cannot_edit_another_users_review(self):
        """Regression guard: perform_update allows only the owner (or staff)."""
        review = self._alice_review()
        self.auth(self.bob)
        r = self.client.patch(f"/api/reviews/{review.id}/", {"rating": 1}, format="json")
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)
        review.refresh_from_db()
        self.assertEqual(review.rating, 4)

    def test_staff_can_delete_any_review(self):
        """Moderation keeps working alongside the SEC-1 ownership check."""
        review = self._alice_review()
        self.auth(self.staff)
        r = self.client.delete(f"/api/reviews/{review.id}/")
        self.assertEqual(r.status_code, status.HTTP_204_NO_CONTENT)


class DraftLeakTests(AuditBase):
    def test_authors_list_hides_drafts_from_the_public(self):
        """[SEC-2] Nested author books are filtered to published ones for the public."""
        r = self.client.get("/api/authors/")
        titles = {b["title"] for a in r.data["results"] for b in a["books"]}
        self.assertIn("Owned Title", titles)
        self.assertNotIn("Draft Title", titles)

    def test_author_detail_hides_drafts_from_non_staff(self):
        """[SEC-2]"""
        self.auth(self.alice)
        r = self.client.get(f"/api/authors/{self.author.id}/")
        self.assertNotIn("Draft Title", {b["title"] for b in r.data["books"]})

    def test_author_detail_shows_drafts_to_staff(self):
        self.auth(self.staff)
        r = self.client.get(f"/api/authors/{self.author.id}/")
        self.assertIn("Draft Title", {b["title"] for b in r.data["books"]})


class CheckoutGuardTests(AuditBase):
    def checkout(self, payload):
        return self.client.post("/api/payments/checkout/", payload, format="json")

    def test_checkout_rejects_a_draft_book(self):
        """[SEC-3] Checkout refuses an unpublished book (no payment is created)."""
        self.auth(self.alice)
        r = self.checkout({"item_type": "book", "book_id": self.draft.id})
        self.assertIn(r.status_code, (status.HTTP_400_BAD_REQUEST, status.HTTP_404_NOT_FOUND))
        self.assertFalse(Payment.objects.filter(book=self.draft).exists())

    def test_checkout_rejects_a_draft_collection(self):
        """[SEC-3]"""
        hidden = Collection.objects.create(
            title="Hidden Bundle", price="100.00", is_published=False
        )
        CollectionItem.objects.create(collection=hidden, book=self.book)
        self.auth(self.alice)
        r = self.checkout({"item_type": "collection", "collection_slug": hidden.slug})
        self.assertIn(r.status_code, (status.HTTP_400_BAD_REQUEST, status.HTTP_404_NOT_FOUND))
        self.assertFalse(Payment.objects.filter(collection=hidden).exists())

    def test_checkout_with_a_non_numeric_book_id_is_a_400(self):
        """[ROB-3] The checkout payload is validated before any lookup (no 500)."""
        self.auth(self.alice)
        self.allow_500()
        r = self.checkout({"item_type": "book", "book_id": "abc"})
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)

    def test_a_free_book_can_be_acquired_without_a_gateway(self):
        """[UX-1] A ₹0 book (YouTube imports default to ₹0) is acquired without a
        gateway: checkout returns provider "free" and grants access immediately."""
        free = Book.objects.create(
            title="Free Title", price="0.00", published=date(2024, 1, 1), author=self.author
        )
        self.auth(self.alice)
        r = self.checkout({"item_type": "book", "book_id": free.id})
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        self.assertEqual(r.data.get("provider"), "free")
        self.assertTrue(user_can_read(self.alice, free))

    def test_an_out_of_stock_book_cannot_be_bought(self):
        """[DATA-8] `in_stock` is enforced at checkout (design decision D2: keep
        the field and enforce it)."""
        self.book.in_stock = False
        self.book.save()
        self.auth(self.alice)
        r = self.checkout({"item_type": "book", "book_id": self.book.id})
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class ThrottleBypassTests(AuditBase):
    def test_login_throttle_cannot_be_bypassed_with_a_spoofed_x_forwarded_for(self):
        """[SEC-4] Rotating a spoofed X-Forwarded-For can't dodge the login limit:
        LoginUsernameThrottle keys on the username, and NUM_PROXIES is
        configurable for the IP-keyed throttle."""
        from .views import AuthRateThrottle

        limit = AuthRateThrottle().num_requests
        self.assertLessEqual(limit, 300, "auth throttle rate too high to exercise")
        last = None
        for i in range(limit + 1):
            last = self.client.post(
                "/api/auth/login/",
                {"username": "alice", "password": "wrong-password"},
                format="json",
                HTTP_X_FORWARDED_FOR=f"10.{(i >> 16) & 255}.{(i >> 8) & 255}.{i & 255}",
            )
        self.assertEqual(last.status_code, status.HTTP_429_TOO_MANY_REQUESTS)


class AdminUserGuardTests(AuditBase):
    def test_staff_cannot_strip_a_superuser_of_admin_rights(self):
        """[SEC-5]"""
        root = User.objects.create_superuser("root", "root@example.com", "rootpass123!")
        self.auth(self.staff)
        r = self.client.patch(f"/api/admin/users/{root.id}/", {"is_staff": False}, format="json")
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)
        root.refresh_from_db()
        self.assertTrue(root.is_staff)

    def test_staff_cannot_demote_themselves(self):
        """Regression guard for the existing lock-out protection."""
        self.auth(self.staff)
        r = self.client.patch(
            f"/api/admin/users/{self.staff.id}/", {"is_staff": False}, format="json"
        )
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)


class BookmarkScopeTests(AuditBase):
    def test_a_bookmark_cannot_be_moved_to_an_unowned_book(self):
        """[SEC-6] perform_update re-checks ownership of the (possibly new) book."""
        self.own(self.alice, self.book)
        self.auth(self.alice)
        bm = self.client.post("/api/bookmarks/", {"book": self.book.id, "page": 3}, format="json")
        self.assertEqual(bm.status_code, status.HTTP_201_CREATED)
        r = self.client.patch(
            f"/api/bookmarks/{bm.data['id']}/", {"book": self.video_book.id}, format="json"
        )
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)


class RegistrationTests(AuditBase):
    def test_a_password_similar_to_the_username_is_rejected(self):
        """[SEC-7] validate_password() runs with the would-be user, so
        UserAttributeSimilarityValidator fires."""
        r = self.client.post("/api/auth/register/", {
            "username": "marcellus", "email": "m@example.com", "password": "marcellus2024",
        }, format="json")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("password", r.data)

    def test_a_duplicate_email_is_rejected(self):
        """[UX-6] E-mails are unique (needed by password-reset / verification flows)."""
        first = self.client.post("/api/auth/register/", {
            "username": "one", "email": "same@example.com", "password": "Str0ngPass!42",
        }, format="json")
        self.assertEqual(first.status_code, status.HTTP_201_CREATED)
        # An address nobody has confirmed can be claimed by someone who can
        # (see tests_flows.AbandonedSignupTests), so confirm the first account.
        EmailVerification.objects.create(
            user=User.objects.get(username="one"), email="same@example.com"
        )
        second = self.client.post("/api/auth/register/", {
            "username": "two", "email": "same@example.com", "password": "Str0ngPass!42",
        }, format="json")
        self.assertEqual(second.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("email", second.data)


# ===========================================================================
# ROB — robustness (requests that currently produce a 500)
# ===========================================================================

class RobustnessTests(AuditBase):
    def test_a_duplicate_review_is_a_400_not_a_500(self):
        """[ROB-1] Review.unique_together is mirrored by a serializer validator,
        so a second review is a 400 instead of an IntegrityError."""
        self.own(self.alice, self.book)
        self.auth(self.alice)
        first = self.client.post("/api/reviews/", {"book": self.book.id, "rating": 5}, format="json")
        self.assertEqual(first.status_code, status.HTTP_201_CREATED)
        self.allow_500()
        second = self.client.post("/api/reviews/", {"book": self.book.id, "rating": 3}, format="json")
        self.assertEqual(second.status_code, status.HTTP_400_BAD_REQUEST)

    def test_a_non_numeric_book_filter_is_a_400_not_a_500(self):
        """[ROB-2] ?book= is parsed by int_param, so garbage is a 400."""
        self.auth(self.alice)
        self.allow_500()
        for path in ("/api/reviews/?book=abc", "/api/bookmarks/?book=abc", "/api/annotations/?book=abc"):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, status.HTTP_400_BAD_REQUEST)

    def test_creating_a_book_with_an_ambiguous_author_name_does_not_500(self):
        """[ROB-6] Author.name isn't unique; author_name resolution picks the oldest match."""
        Author.objects.create(name="Twin")
        Author.objects.create(name="Twin")
        self.auth(self.staff)
        self.allow_500()
        r = self.client.post("/api/books/", {
            "title": "T", "author_name": "Twin", "price": "1.00", "published": "2024-01-01",
        }, format="json")
        self.assertIn(r.status_code, (status.HTTP_201_CREATED, status.HTTP_400_BAD_REQUEST))

    def test_youtube_import_with_a_non_numeric_price_is_a_400(self):
        """[ROB-7] The import payload is validated before any network call or insert."""
        info = {
            "video_id": "dQw4w9WgXcQ", "title": "Imported", "author_name": "Channel",
            "thumbnail_url": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
            "embed_url": "https://www.youtube.com/embed/dQw4w9WgXcQ",
            "watch_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        }
        self.auth(self.staff)
        self.allow_500()
        with patch("store.views.fetch_oembed", return_value=info), \
             patch("store.views.download_bytes", side_effect=OSError("offline")):
            r = self.client.post("/api/admin/import-youtube/", {
                "urls": ["https://youtu.be/dQw4w9WgXcQ"], "price": "abc",
            }, format="json")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Book.objects.filter(title="Imported").exists())


class RangeRequestTests(AuditBase):
    def test_a_suffix_byte_range_returns_the_tail_of_the_file(self):
        """[ROB-8] `Range: bytes=-N` returns the LAST N bytes."""
        self.own(self.alice, self.book)
        self.auth(self.alice)
        size = len(PDF_BYTES)
        r = self.client.get(f"/api/books/{self.book.id}/file/", HTTP_RANGE="bytes=-10")
        self.assertEqual(r.status_code, status.HTTP_206_PARTIAL_CONTENT)
        self.assertEqual(r["Content-Range"], f"bytes {size - 10}-{size - 1}/{size}")
        self.assertEqual(b"".join(r.streaming_content), PDF_BYTES[-10:])

    def test_a_normal_byte_range_is_served(self):
        """Regression guard: ordinary ranges (what <audio> sends) work."""
        self.own(self.alice, self.book)
        self.auth(self.alice)
        r = self.client.get(f"/api/books/{self.book.id}/file/", HTTP_RANGE="bytes=2-5")
        self.assertEqual(r.status_code, status.HTTP_206_PARTIAL_CONTENT)
        self.assertEqual(b"".join(r.streaming_content), PDF_BYTES[2:6])


# ===========================================================================
# DATA — validation and destructive operations
# ===========================================================================

class ValidationTests(AuditBase):
    def test_progress_rejects_out_of_range_values(self):
        """[DATA-1]"""
        self.own(self.alice, self.book)
        self.auth(self.alice)
        for payload in ({"percent": 150}, {"percent": -1}, {"last_page": 0}, {"audio_position": -5}):
            with self.subTest(payload=payload):
                r = self.client.put(f"/api/books/{self.book.id}/progress/", payload, format="json")
                self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)

    def test_review_rating_bounds_are_enforced_on_the_model(self):
        """[DATA-2] The model itself enforces 1..5 (admin / shell can't store 9)."""
        review = Review(user=self.alice, book=self.book, rating=9)
        with self.assertRaises(ValidationError):
            review.full_clean()

    def test_a_negative_book_price_is_rejected(self):
        """[DATA-3]"""
        self.auth(self.staff)
        r = self.client.post("/api/books/", {
            "title": "Neg", "author_name": "A", "price": "-5.00", "published": "2024-01-01",
        }, format="json")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("price", r.data)


class DestructiveDeleteTests(AuditBase):
    def test_deleting_a_purchased_book_is_refused(self):
        """[DATA-4] Purchase.book is PROTECT: deleting an owned book is refused
        with a 409 (unpublish instead) rather than emptying buyers' libraries."""
        self.own(self.alice, self.book)
        self.auth(self.staff)
        r = self.client.delete(f"/api/books/{self.book.id}/")
        self.assertIn(r.status_code, (status.HTTP_400_BAD_REQUEST, status.HTTP_409_CONFLICT))
        self.assertTrue(Purchase.objects.filter(user=self.alice, book=self.book).exists())

    def test_deleting_an_author_with_purchased_books_is_refused(self):
        """[DATA-5] Book.author is PROTECT, so DELETE /authors/{id}/ can't wipe the
        author's catalogue and every purchase of it."""
        self.own(self.alice, self.book)
        self.auth(self.staff)
        r = self.client.delete(f"/api/authors/{self.author.id}/")
        self.assertIn(r.status_code, (status.HTTP_400_BAD_REQUEST, status.HTTP_409_CONFLICT))
        self.assertTrue(Book.objects.filter(pk=self.book.pk).exists())

    def test_deleting_a_user_keeps_the_payment_audit_trail(self):
        """[DATA-6] Payment.user is PROTECT: deleting a user with order history is
        refused (deactivate instead), so real-money records survive."""
        Payment.objects.create(
            user=self.bob, kind=Payment.Kind.BOOK, book=self.book, amount="9.99",
            currency="INR", gateway=Payment.Gateway.RAZORPAY,
            gateway_order_id="order_audit_1", status=Payment.Status.PAID,
        )
        self.auth(self.staff)
        self.client.delete(f"/api/admin/users/{self.bob.id}/")
        self.assertTrue(Payment.objects.filter(gateway_order_id="order_audit_1").exists())


class AdminStatsTests(AuditBase):
    def test_media_counts_only_count_books_with_that_medium(self):
        """Regression guard (verified during the audit): Django stores "" for
        an unset FileField, so exclude(field="") is correct. Keep this if the
        counts are ever rewritten (e.g. to annotate or use isnull)."""
        self.auth(self.staff)
        r = self.client.get("/api/admin/stats/")
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.assertEqual(r.data["with_pdf"], 1)    # only self.book
        self.assertEqual(r.data["with_audio"], 0)
        self.assertEqual(r.data["with_video"], 1)  # video_book, via video_url


# ===========================================================================
# UX — behaviour users hit directly
# ===========================================================================

class OwnedContentVisibilityTests(AuditBase):
    def test_an_owner_keeps_access_to_a_book_that_is_later_unpublished(self):
        """[UX-2] Library, detail page and progress endpoint agree: an owner
        keeps access after the book is unpublished."""
        self.own(self.alice, self.book)
        self.book.is_published = False
        self.book.save()
        self.auth(self.alice)
        self.assertEqual(self.client.get(f"/api/books/{self.book.id}/").status_code, status.HTTP_200_OK)
        r = self.client.put(f"/api/books/{self.book.id}/progress/", {"last_page": 2}, format="json")
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.assertIn(self.book.id, [e["book"]["id"] for e in self.client.get("/api/library/").data["results"]])

    def test_an_owner_keeps_access_to_a_collection_that_is_later_unpublished(self):
        """[UX-2]"""
        bundle = Collection.objects.create(title="Bought Bundle", price="50.00", is_published=True)
        CollectionItem.objects.create(collection=bundle, book=self.book)
        CollectionPurchase.objects.create(user=self.alice, collection=bundle, price_paid="50.00")
        bundle.is_published = False
        bundle.save()
        self.auth(self.alice)
        mine = self.client.get("/api/collections/mine/")
        self.assertIn(bundle.slug, [c["slug"] for c in mine.data])  # listed here...
        self.assertEqual(self.client.get(f"/api/collections/{bundle.slug}/").status_code, status.HTTP_200_OK)

    def test_books_in_open_collections_appear_in_the_library(self):
        """[UX-3] Books the page calls "In your library" (is_owned via an open
        collection) are also listed by /library/."""
        shelf = Collection.objects.create(title="Free Shelf", is_open=True, is_published=True)
        CollectionItem.objects.create(collection=shelf, book=self.book)
        self.auth(self.alice)
        self.assertTrue(self.client.get(f"/api/books/{self.book.id}/").data["is_owned"])
        self.assertIn(self.book.id, [e["book"]["id"] for e in self.client.get("/api/library/").data["results"]])


class TokenLifetimeTests(AuditBase):
    def test_login_refreshes_the_token_expiry_window(self):
        """[UX-4] Login rotates the token, so the expiry window counts from the
        LATEST login, not the first one."""
        token = Token.objects.create(user=self.alice)
        Token.objects.filter(pk=token.pk).update(created=timezone.now() - timedelta(days=29))
        r = self.client.post("/api/auth/login/", {"username": "alice", "password": "alicepass123!"}, format="json")
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        fresh = Token.objects.get(user=self.alice)
        self.assertGreater(fresh.created, timezone.now() - timedelta(minutes=5))


class CollectionEditingTests(AuditBase):
    def _collection(self):
        c = Collection.objects.create(title="Edit Me", price="0")
        CollectionItem.objects.create(collection=c, book=self.book, position=0)
        CollectionItem.objects.create(collection=c, book=self.video_book, position=1)
        return c

    def test_a_json_patch_with_empty_book_ids_clears_the_books(self):
        """Regression guard: the JSON path works."""
        c = self._collection()
        self.auth(self.staff)
        r = self.client.patch(f"/api/collections/{c.slug}/", {"book_ids": []}, format="json")
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.assertEqual(c.items.count(), 0)

    def test_a_multipart_patch_can_clear_the_books(self):
        """[UX-5] The admin form always posts multipart; an empty `book_ids`
        value means "no books", so removing every book is possible."""
        c = self._collection()
        self.auth(self.staff)
        r = self.client.patch(f"/api/collections/{c.slug}/", {"book_ids": ""}, format="multipart")
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        self.assertEqual(c.items.count(), 0)

    def test_duplicate_book_ids_do_not_500_or_wipe_the_collection(self):
        """[ROB-4] Duplicate book ids are de-duplicated and the update runs in a
        transaction, so a bad edit can't 500 or leave the collection empty."""
        c = self._collection()
        self.auth(self.staff)
        self.allow_500()
        r = self.client.patch(
            f"/api/collections/{c.slug}/", {"book_ids": [self.book.id, self.book.id]}, format="json"
        )
        self.assertIn(r.status_code, (status.HTTP_200_OK, status.HTTP_400_BAD_REQUEST))
        self.assertGreaterEqual(c.items.count(), 1, "a failed edit must not wipe existing books")

    def test_reserved_slugs_are_rejected(self):
        """[ROB-5] "featured" and "mine" are router actions under /collections/,
        so those slugs are rejected (the collection would be unreachable)."""
        self.auth(self.staff)
        r = self.client.post("/api/collections/", {"title": "Oops", "slug": "featured"}, format="json")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)


# ===========================================================================
# PAY — payments
# ===========================================================================

@override_settings(**RZP_KEYS)
class WebhookFailureTests(AuditBase):
    def _signed_post(self, body):
        raw = json.dumps(body)
        signature = hmac.new(
            RZP_KEYS["RAZORPAY_WEBHOOK_SECRET"].encode(), raw.encode(), hashlib.sha256
        ).hexdigest()
        return self.client.post(
            "/api/payments/webhook/razorpay/", data=raw,
            content_type="application/json", HTTP_X_RAZORPAY_SIGNATURE=signature,
        )

    def test_a_payment_failed_event_marks_the_payment_failed(self):
        """[PAY-1] The webhook handles payment.failed, so declined payments
        don't sit in `created` forever."""
        payment = Payment.objects.create(
            user=self.alice, kind=Payment.Kind.BOOK, book=self.book, amount="9.99",
            currency="INR", gateway=Payment.Gateway.RAZORPAY, gateway_order_id="order_wh_fail",
        )
        r = self._signed_post({
            "event": "payment.failed",
            "payload": {"payment": {"entity": {
                "id": "pay_fail_1", "order_id": "order_wh_fail",
                "error_description": "Card declined by issuer",
            }}},
        })
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        payment.refresh_from_db()
        self.assertEqual(payment.status, Payment.Status.FAILED)
        self.assertIn("declined", payment.error_message.lower())


# ===========================================================================
# PERF — query counts
# ===========================================================================

class QueryCountTests(AuditBase):
    def _owned_books(self, n):
        for i in range(n):
            b = Book.objects.create(
                title=f"Lib {i}", price="1.00", published=date(2024, 1, 1), author=self.author
            )
            Purchase.objects.create(user=self.alice, book=b, price_paid="1.00")
            Review.objects.create(user=self.bob, book=b, rating=3)

    def test_the_library_query_count_is_constant(self):
        """[PERF-1] /library/ passes bulk ratings/ownership context to the nested
        BookListSerializer, so its query count doesn't grow per book."""
        self._owned_books(2)
        self.auth(self.alice)
        with CaptureQueriesContext(connection) as small:
            self.assertEqual(self.client.get("/api/library/").status_code, 200)
        self._owned_books(6)
        with CaptureQueriesContext(connection) as large:
            self.client.get("/api/library/")
        self.assertEqual(
            len(small.captured_queries), len(large.captured_queries),
            f"/library/ queries grew {len(small.captured_queries)} -> {len(large.captured_queries)}",
        )

    def test_the_authors_list_query_count_is_constant(self):
        """[PERF-2] /authors/ prefetches books and bulk context (no N+1)."""
        for i in range(2):
            Book.objects.create(title=f"A{i}", price="1.00", published=date(2024, 1, 1), author=self.author)
        with CaptureQueriesContext(connection) as small:
            self.assertEqual(self.client.get("/api/authors/").status_code, 200)
        for i in range(6):
            Book.objects.create(title=f"B{i}", price="1.00", published=date(2024, 1, 1), author=self.author)
        with CaptureQueriesContext(connection) as large:
            self.client.get("/api/authors/")
        self.assertEqual(
            len(small.captured_queries), len(large.captured_queries),
            f"/authors/ queries grew {len(small.captured_queries)} -> {len(large.captured_queries)}",
        )


# ===========================================================================
# OPS — repository hygiene
# ===========================================================================

class MigrationDriftTests(TestCase):
    def test_models_and_migrations_agree(self):
        """[OPS-1] protected_storage resolves PROTECTED_MEDIA_ROOT lazily, so no
        machine-specific path is serialised into migrations and every machine
        (CI, Render) sees models and migrations in agreement."""
        out = io.StringIO()
        try:
            call_command("makemigrations", "--check", "--dry-run", stdout=out, stderr=out)
        except SystemExit:
            self.fail("Model changes without a migration:\n" + out.getvalue())
