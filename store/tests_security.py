"""Regression tests for the security audit findings.

Each test pins the *fixed* behaviour, so a future refactor that reintroduces one
of these bugs fails here. Findings are referenced by their audit id (H1, M4, ...)
so the tests and the report stay traceable to each other.

Replaces the temporary tests_audit_proof.py, which asserted the vulnerable
behaviour to demonstrate the bugs before they were fixed.
"""
from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from . import lockout
from .models import (
    Annotation,
    Author,
    Book,
    Bookmark,
    Collection,
    CollectionItem,
    EmailOTP,
    EmailVerification,
    Purchase,
    Review,
)
from .signing import make_media_ticket

User = get_user_model()
PDF_BYTES = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"
AUDIO_BYTES = b"ID3" + b"\x00" * 512


class SecurityBase(APITestCase):
    def setUp(self):
        cache.clear()
        self.alice = User.objects.create_user(
            "alice", email="alice@example.com", password="alicepass123!"
        )
        self.bob = User.objects.create_user(
            "bob", email="bob@example.com", password="bobpass123!"
        )
        self.staff = User.objects.create_user(
            "editor", email="editor@example.com", password="editorpass123!", is_staff=True
        )
        self.root = User.objects.create_user(
            "root", email="root@example.com", password="rootpass123!",
            is_staff=True, is_superuser=True,
        )
        self.author = Author.objects.create(name="A. Writer")
        self.book = Book.objects.create(
            title="Owned", author=self.author, price=Decimal("100"),
            published=date.today(),
        )
        self.other = Book.objects.create(
            title="NotOwned", author=self.author, price=Decimal("100"),
            published=date.today(),
        )
        Purchase.objects.create(
            user=self.alice, book=self.book, price_paid=Decimal("100")
        )

    def verify(self, *users):
        """Mark accounts' addresses as confirmed — what established members are
        once they've been through the signup code step."""
        for user in users:
            EmailVerification.objects.update_or_create(
                user=user, defaults={"email": user.email}
            )

    def ticket_url(self, book, kind="pdf"):
        endpoint = "file" if kind == "pdf" else kind
        return f"/api/books/{book.id}/{endpoint}/"


# ---------------------------------------------------------------------------
# H1 — review deletion authorization
# ---------------------------------------------------------------------------

class ReviewAuthorizationTests(SecurityBase):
    def test_cannot_delete_another_users_review(self):
        review = Review.objects.create(user=self.alice, book=self.book, rating=5)
        self.client.force_authenticate(self.bob)
        resp = self.client.delete(f"/api/reviews/{review.id}/")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(Review.objects.filter(id=review.id).exists())

    def test_can_delete_own_review(self):
        review = Review.objects.create(user=self.alice, book=self.book, rating=5)
        self.client.force_authenticate(self.alice)
        resp = self.client.delete(f"/api/reviews/{review.id}/")
        self.assertEqual(resp.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Review.objects.filter(id=review.id).exists())

    def test_staff_can_moderate_any_review(self):
        review = Review.objects.create(user=self.alice, book=self.book, rating=1)
        self.client.force_authenticate(self.staff)
        resp = self.client.delete(f"/api/reviews/{review.id}/")
        self.assertEqual(resp.status_code, status.HTTP_204_NO_CONTENT)

    # M5 — the book FK can't be moved to an unowned book after creation
    def test_cannot_move_review_to_unowned_book(self):
        review = Review.objects.create(user=self.alice, book=self.book, rating=5)
        self.client.force_authenticate(self.alice)
        resp = self.client.patch(
            f"/api/reviews/{review.id}/", {"book": self.other.id}, format="json"
        )
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)
        review.refresh_from_db()
        self.assertEqual(review.book_id, self.book.id)

    def test_can_still_edit_own_review_text(self):
        review = Review.objects.create(user=self.alice, book=self.book, rating=3)
        self.client.force_authenticate(self.alice)
        resp = self.client.patch(
            f"/api/reviews/{review.id}/", {"rating": 5, "comment": "Better"},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        review.refresh_from_db()
        self.assertEqual(review.rating, 5)


class OwnedResourceTests(SecurityBase):
    """M5 for bookmarks and annotations."""

    def test_cannot_move_bookmark_to_unowned_book(self):
        bm = Bookmark.objects.create(user=self.alice, book=self.book, page=3)
        self.client.force_authenticate(self.alice)
        resp = self.client.patch(
            f"/api/bookmarks/{bm.id}/", {"book": self.other.id}, format="json"
        )
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)
        bm.refresh_from_db()
        self.assertEqual(bm.book_id, self.book.id)

    def test_cannot_move_annotation_to_unowned_book(self):
        ann = Annotation.objects.create(
            user=self.alice, book=self.book, page=2, note="hi"
        )
        self.client.force_authenticate(self.alice)
        resp = self.client.patch(
            f"/api/annotations/{ann.id}/", {"book": self.other.id}, format="json"
        )
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_can_edit_bookmark_without_touching_book(self):
        bm = Bookmark.objects.create(user=self.alice, book=self.book, page=3)
        self.client.force_authenticate(self.alice)
        resp = self.client.patch(
            f"/api/bookmarks/{bm.id}/", {"label": "Chapter 2"}, format="json"
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# H2 / H3 — protected media authentication
# ---------------------------------------------------------------------------

class MediaTicketTests(SecurityBase):
    def setUp(self):
        super().setUp()
        self.book.pdf_file.save("p.pdf", ContentFile(PDF_BYTES), save=True)
        self.book.audio_file.save("a.mp3", ContentFile(AUDIO_BYTES), save=True)

    def issue(self, user, book, kind="pdf"):
        self.client.force_authenticate(user)
        resp = self.client.post(
            f"/api/books/{book.id}/media-ticket/", {"kind": kind}, format="json"
        )
        self.client.force_authenticate(None)
        return resp

    def test_owner_can_issue_and_use_a_ticket(self):
        resp = self.issue(self.alice, self.book, "pdf")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        streamed = self.client.get(
            f"{self.ticket_url(self.book)}?ticket={resp.data['ticket']}"
        )
        self.assertEqual(streamed.status_code, status.HTTP_200_OK)
        self.assertEqual(b"".join(streamed.streaming_content), PDF_BYTES)

    def test_non_owner_cannot_issue_a_ticket(self):
        resp = self.issue(self.bob, self.book, "pdf")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_anonymous_cannot_issue_a_ticket(self):
        resp = self.client.post(
            f"/api/books/{self.book.id}/media-ticket/", {"kind": "pdf"}, format="json"
        )
        self.assertIn(
            resp.status_code,
            (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN),
        )

    # H3 — the raw account token must no longer work as a media credential
    def test_account_token_is_not_accepted_in_the_query_string(self):
        token, _ = Token.objects.get_or_create(user=self.alice)
        resp = self.client.get(f"{self.ticket_url(self.book)}?token={token.key}")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_ticket_is_scoped_to_one_book(self):
        Purchase.objects.create(
            user=self.alice, book=self.other, price_paid=Decimal("100")
        )
        self.other.pdf_file.save("o.pdf", ContentFile(PDF_BYTES), save=True)
        ticket = make_media_ticket(self.alice, self.book.id, "pdf")
        # Alice owns both books, but this ticket names only the first one.
        resp = self.client.get(f"{self.ticket_url(self.other)}?ticket={ticket}")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_ticket_is_scoped_to_one_medium(self):
        ticket = make_media_ticket(self.alice, self.book.id, "pdf")
        resp = self.client.get(f"{self.ticket_url(self.book, 'audio')}?ticket={ticket}")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_tampered_ticket_is_rejected(self):
        ticket = make_media_ticket(self.alice, self.book.id, "pdf")
        resp = self.client.get(f"{self.ticket_url(self.book)}?ticket={ticket[:-3]}xyz")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

    @override_settings(MEDIA_TICKET_TTL_SECONDS=1)
    def test_expired_ticket_is_rejected(self):
        ticket = make_media_ticket(self.alice, self.book.id, "pdf")
        future = timezone.now() + timedelta(seconds=5)
        with patch("django.core.signing.time.time", return_value=future.timestamp()):
            resp = self.client.get(f"{self.ticket_url(self.book)}?ticket={ticket}")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

    # H2 — a deactivated account authenticates nowhere
    def test_deactivated_user_ticket_is_rejected(self):
        ticket = make_media_ticket(self.alice, self.book.id, "pdf")
        self.alice.is_active = False
        self.alice.save(update_fields=["is_active"])
        resp = self.client.get(f"{self.ticket_url(self.book)}?ticket={ticket}")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_deactivated_user_header_auth_is_rejected(self):
        token, _ = Token.objects.get_or_create(user=self.alice)
        self.alice.is_active = False
        self.alice.save(update_fields=["is_active"])
        resp = self.client.get(
            self.ticket_url(self.book), HTTP_AUTHORIZATION=f"Token {token.key}"
        )
        self.assertEqual(resp.status_code, status.HTTP_401_UNAUTHORIZED)

    # L3 — suffix ranges mean "the last N bytes"
    def test_suffix_range_returns_the_tail(self):
        resp = self.issue(self.alice, self.book, "pdf")
        ticket = resp.data["ticket"]
        streamed = self.client.get(
            f"{self.ticket_url(self.book)}?ticket={ticket}", HTTP_RANGE="bytes=-10"
        )
        self.assertEqual(streamed.status_code, status.HTTP_206_PARTIAL_CONTENT)
        self.assertEqual(b"".join(streamed.streaming_content), PDF_BYTES[-10:])
        size = len(PDF_BYTES)
        self.assertEqual(
            streamed["Content-Range"], f"bytes {size - 10}-{size - 1}/{size}"
        )

    def test_normal_range_still_works(self):
        resp = self.issue(self.alice, self.book, "pdf")
        streamed = self.client.get(
            f"{self.ticket_url(self.book)}?ticket={resp.data['ticket']}",
            HTTP_RANGE="bytes=0-4",
        )
        self.assertEqual(streamed.status_code, status.HTTP_206_PARTIAL_CONTENT)
        self.assertEqual(b"".join(streamed.streaming_content), PDF_BYTES[:5])


# ---------------------------------------------------------------------------
# M1 — draft content is not purchasable or readable
# ---------------------------------------------------------------------------

class DraftContentTests(SecurityBase):
    def setUp(self):
        super().setUp()
        self.verify(self.alice, self.bob)
        self.draft = Book.objects.create(
            title="Unreleased", author=self.author, price=Decimal("500"),
            published=date.today(), is_published=False,
        )
        self.draft.pdf_file.save("d.pdf", ContentFile(PDF_BYTES), save=True)

    def test_cannot_checkout_an_unpublished_book(self):
        self.client.force_authenticate(self.bob)
        resp = self.client.post(
            "/api/payments/checkout/",
            {"item_type": "book", "book_id": self.draft.id}, format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_404_NOT_FOUND)

    def test_cannot_checkout_an_unpublished_collection(self):
        collection = Collection.objects.create(
            title="Draft Bundle", price=Decimal("999"), is_published=False
        )
        CollectionItem.objects.create(collection=collection, book=self.draft)
        self.client.force_authenticate(self.bob)
        resp = self.client.post(
            "/api/payments/checkout/",
            {"item_type": "collection", "collection_slug": collection.slug},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_404_NOT_FOUND)

    def test_draft_not_streamable_even_if_somehow_purchased(self):
        # Simulate ownership acquired before the book was unpublished.
        Purchase.objects.create(
            user=self.bob, book=self.draft, price_paid=Decimal("500")
        )
        self.client.force_authenticate(self.bob)
        resp = self.client.get(f"/api/books/{self.draft.id}/file/")
        self.assertEqual(resp.status_code, status.HTTP_404_NOT_FOUND)

    def test_staff_can_still_checkout_a_draft_to_test_the_flow(self):
        self.client.force_authenticate(self.root)
        resp = self.client.post(
            "/api/payments/checkout/",
            {"item_type": "book", "book_id": self.draft.id}, format="json",
        )
        # Staff already "own" everything, so checkout refuses for that reason —
        # a 400, not the 404 a non-staff user gets. Either way no order is made.
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(resp.data["code"], "owned")

    def test_staff_can_preview_draft_media(self):
        self.client.force_authenticate(self.staff)
        resp = self.client.get(f"/api/books/{self.draft.id}/file/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

    def test_non_numeric_book_id_is_a_400_not_a_500(self):
        self.client.force_authenticate(self.bob)
        resp = self.client.post(
            "/api/payments/checkout/",
            {"item_type": "book", "book_id": "not-a-number"}, format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)


# ---------------------------------------------------------------------------
# M4 — per-account login lockout
# ---------------------------------------------------------------------------

@override_settings(LOGIN_MAX_FAILURES=3, LOGIN_LOCKOUT_SECONDS=600)
class LoginLockoutTests(SecurityBase):
    def setUp(self):
        super().setUp()
        self.verify(self.alice, self.bob)  # unverified accounts get a 403, not a token

    def attempt(self, password):
        return self.client.post(
            "/api/auth/login/",
            {"username": "alice", "password": password}, format="json",
        )

    def test_account_locks_after_the_configured_failures(self):
        for _ in range(3):
            self.assertEqual(
                self.attempt("wrong").status_code, status.HTTP_400_BAD_REQUEST
            )
        locked = self.attempt("wrong")
        self.assertEqual(locked.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertIn("Retry-After", locked)

    def test_lockout_blocks_even_the_correct_password(self):
        for _ in range(3):
            self.attempt("wrong")
        resp = self.attempt("alicepass123!")
        self.assertEqual(resp.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_successful_login_clears_the_counter(self):
        self.attempt("wrong")
        self.attempt("wrong")
        self.assertEqual(self.attempt("alicepass123!").status_code, status.HTTP_200_OK)
        self.assertFalse(lockout.is_locked("alice"))
        # A fresh run of failures is needed to lock again.
        self.attempt("wrong")
        self.assertEqual(
            self.attempt("wrong").status_code, status.HTTP_400_BAD_REQUEST
        )

    def test_lockout_is_case_insensitive(self):
        for _ in range(3):
            self.client.post(
                "/api/auth/login/",
                {"username": "ALICE", "password": "wrong"}, format="json",
            )
        self.assertTrue(lockout.is_locked("alice"))

    def test_other_accounts_are_unaffected(self):
        for _ in range(3):
            self.attempt("wrong")
        resp = self.client.post(
            "/api/auth/login/",
            {"username": "bob", "password": "bobpass123!"}, format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

    @override_settings(LOGIN_MAX_FAILURES=0)
    def test_zero_disables_the_feature(self):
        for _ in range(6):
            self.attempt("wrong")
        self.assertFalse(lockout.is_locked("alice"))


# ---------------------------------------------------------------------------
# M6 — one account per email address
# ---------------------------------------------------------------------------

class RegistrationTests(SecurityBase):
    def register(self, **kwargs):
        body = {"username": "newbie", "password": "Str0ngPass!x9"}
        body.update(kwargs)
        return self.client.post("/api/auth/register/", body, format="json")

    def test_duplicate_email_is_rejected(self):
        resp = self.register(email="alice@example.com")
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("email", resp.data)

    def test_duplicate_email_is_rejected_case_insensitively(self):
        resp = self.register(email="ALICE@Example.COM")
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_email_is_required(self):
        resp = self.client.post(
            "/api/auth/register/",
            {"username": "noemail", "password": "Str0ngPass!x9"}, format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("email", resp.data)

    def test_email_is_stored_lowercased(self):
        resp = self.register(email="Mixed@Case.COM")
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(
            User.objects.get(username="newbie").email, "mixed@case.com"
        )

    def test_duplicate_username_still_rejected(self):
        resp = self.register(username="ALICE", email="fresh@example.com")
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_registration_sends_a_verification_code(self):
        mail.outbox.clear()
        resp = self.register(email="fresh@example.com")
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertTrue(resp.data["verification_required"])
        self.assertNotIn("token", resp.data)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(
            EmailOTP.objects.filter(purpose=EmailOTP.Purpose.SIGNUP).count(), 1
        )

    def test_admin_cannot_create_a_duplicate_email_either(self):
        self.client.force_authenticate(self.root)
        resp = self.client.patch(
            f"/api/admin/users/{self.bob.id}/",
            {"email": "alice@example.com"}, format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)


# ---------------------------------------------------------------------------
# M2 — email verification
# ---------------------------------------------------------------------------

class EmailVerificationTests(SecurityBase):
    def send_code(self, user):
        self.client.force_authenticate(user)
        mail.outbox.clear()
        return self.client.post("/api/auth/email/send-code/", {}, format="json")

    def extract_code(self):
        """Pull the 6-digit code out of the sent email body."""
        import re

        match = re.search(r"\b(\d{6})\b", mail.outbox[-1].body)
        return match.group(1)

    def test_verify_with_the_emailed_code(self):
        self.send_code(self.alice)
        code = self.extract_code()
        resp = self.client.post(
            "/api/auth/email/verify/", {"code": code}, format="json"
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertTrue(resp.data["user"]["email_verified"])
        self.assertTrue(
            EmailVerification.objects.filter(user=self.alice).exists()
        )

    def test_wrong_code_is_rejected(self):
        self.send_code(self.alice)
        resp = self.client.post(
            "/api/auth/email/verify/", {"code": "000000"}, format="json"
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_code_is_single_use(self):
        self.send_code(self.alice)
        code = self.extract_code()
        self.client.post("/api/auth/email/verify/", {"code": code}, format="json")
        again = self.client.post(
            "/api/auth/email/verify/", {"code": code}, format="json"
        )
        self.assertEqual(again.status_code, status.HTTP_400_BAD_REQUEST)

    @override_settings(OTP_MAX_ATTEMPTS=3)
    def test_code_burns_after_too_many_attempts(self):
        self.send_code(self.alice)
        code = self.extract_code()
        for _ in range(3):
            self.client.post(
                "/api/auth/email/verify/", {"code": "111111"}, format="json"
            )
        # The real code no longer works — the OTP was consumed by the cap.
        resp = self.client.post(
            "/api/auth/email/verify/", {"code": code}, format="json"
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_plaintext_code_is_never_stored(self):
        self.send_code(self.alice)
        code = self.extract_code()
        otp = EmailOTP.objects.filter(user=self.alice).first()
        self.assertNotIn(code, otp.code_hash)
        self.assertTrue(otp.code_hash.count("$") >= 2)  # a Django hash, not raw

    def test_issuing_a_new_code_invalidates_the_previous_one(self):
        self.send_code(self.alice)
        first = self.extract_code()
        with override_settings(OTP_RESEND_SECONDS=0):
            self.client.post("/api/auth/email/send-code/", {}, format="json")
        resp = self.client.post(
            "/api/auth/email/verify/", {"code": first}, format="json"
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_resend_is_rate_limited(self):
        self.send_code(self.alice)
        resp = self.client.post("/api/auth/email/send-code/", {}, format="json")
        self.assertEqual(resp.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_anonymous_cannot_request_a_code(self):
        resp = self.client.post("/api/auth/email/send-code/", {}, format="json")
        self.assertIn(
            resp.status_code,
            (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN),
        )


# ---------------------------------------------------------------------------
# M3 — password reset and change
# ---------------------------------------------------------------------------

class PasswordResetTests(SecurityBase):
    def request_reset(self, email):
        mail.outbox.clear()
        return self.client.post(
            "/api/auth/password/reset/", {"email": email}, format="json"
        )

    def code_from_mail(self):
        import re

        return re.search(r"\b(\d{6})\b", mail.outbox[-1].body).group(1)

    def test_reset_end_to_end(self):
        self.request_reset("alice@example.com")
        code = self.code_from_mail()
        resp = self.client.post(
            "/api/auth/password/reset/confirm/",
            {
                "email": "alice@example.com",
                "code": code,
                "new_password": "BrandNewPass!42",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.alice.refresh_from_db()
        self.assertTrue(self.alice.check_password("BrandNewPass!42"))

    def test_unknown_email_gets_the_same_response(self):
        known = self.request_reset("alice@example.com")
        unknown = self.request_reset("nobody@example.com")
        self.assertEqual(known.status_code, unknown.status_code)
        self.assertEqual(known.data["detail"], unknown.data["detail"])
        self.assertEqual(len(mail.outbox), 0)  # nothing sent for the unknown one

    def test_reset_invalidates_the_existing_token(self):
        token, _ = Token.objects.get_or_create(user=self.alice)
        self.request_reset("alice@example.com")
        self.client.post(
            "/api/auth/password/reset/confirm/",
            {
                "email": "alice@example.com",
                "code": self.code_from_mail(),
                "new_password": "BrandNewPass!42",
            },
            format="json",
        )
        self.assertFalse(Token.objects.filter(key=token.key).exists())

    def test_reset_clears_a_lockout(self):
        with override_settings(LOGIN_MAX_FAILURES=2):
            for _ in range(2):
                self.client.post(
                    "/api/auth/login/",
                    {"username": "alice", "password": "wrong"}, format="json",
                )
            self.assertTrue(lockout.is_locked("alice"))
            self.request_reset("alice@example.com")
            self.client.post(
                "/api/auth/password/reset/confirm/",
                {
                    "email": "alice@example.com",
                    "code": self.code_from_mail(),
                    "new_password": "BrandNewPass!42",
                },
                format="json",
            )
            self.assertFalse(lockout.is_locked("alice"))

    def test_wrong_reset_code_does_not_change_the_password(self):
        self.request_reset("alice@example.com")
        resp = self.client.post(
            "/api/auth/password/reset/confirm/",
            {
                "email": "alice@example.com",
                "code": "999999",
                "new_password": "BrandNewPass!42",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.alice.refresh_from_db()
        self.assertTrue(self.alice.check_password("alicepass123!"))

    def test_weak_new_password_is_rejected(self):
        self.request_reset("alice@example.com")
        resp = self.client.post(
            "/api/auth/password/reset/confirm/",
            {
                "email": "alice@example.com",
                "code": self.code_from_mail(),
                "new_password": "123",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_signup_code_cannot_be_used_for_a_reset(self):
        """Purposes are namespaced — a verification code must not reset a
        password."""
        self.client.force_authenticate(self.alice)
        mail.outbox.clear()
        self.client.post("/api/auth/email/send-code/", {}, format="json")
        signup_code = self.code_from_mail()
        self.client.force_authenticate(None)
        resp = self.client.post(
            "/api/auth/password/reset/confirm/",
            {
                "email": "alice@example.com",
                "code": signup_code,
                "new_password": "BrandNewPass!42",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)


class PasswordChangeTests(SecurityBase):
    def test_change_password_end_to_end(self):
        self.client.force_authenticate(self.alice)
        resp = self.client.post(
            "/api/auth/password/change/",
            {"current_password": "alicepass123!", "new_password": "An0therPass!7"},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.alice.refresh_from_db()
        self.assertTrue(self.alice.check_password("An0therPass!7"))

    def test_wrong_current_password_is_rejected(self):
        self.client.force_authenticate(self.alice)
        resp = self.client.post(
            "/api/auth/password/change/",
            {"current_password": "nope", "new_password": "An0therPass!7"},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.alice.refresh_from_db()
        self.assertTrue(self.alice.check_password("alicepass123!"))

    def test_change_invalidates_the_old_token(self):
        token, _ = Token.objects.get_or_create(user=self.alice)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")
        resp = self.client.post(
            "/api/auth/password/change/",
            {"current_password": "alicepass123!", "new_password": "An0therPass!7"},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertFalse(Token.objects.filter(key=token.key).exists())
        self.assertEqual(
            self.client.get("/api/auth/me/").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )

    def test_cannot_reuse_the_same_password(self):
        self.client.force_authenticate(self.alice)
        resp = self.client.post(
            "/api/auth/password/change/",
            {"current_password": "alicepass123!", "new_password": "alicepass123!"},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_anonymous_cannot_change_a_password(self):
        resp = self.client.post(
            "/api/auth/password/change/",
            {"current_password": "x", "new_password": "An0therPass!7"},
            format="json",
        )
        self.assertIn(
            resp.status_code,
            (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN),
        )


# ---------------------------------------------------------------------------
# M7 / L2 — privilege separation in the admin console
# ---------------------------------------------------------------------------

class AdminPrivilegeTests(SecurityBase):
    def test_staff_can_list_users(self):
        self.client.force_authenticate(self.staff)
        resp = self.client.get("/api/admin/users/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

    def test_staff_cannot_promote_anyone(self):
        self.client.force_authenticate(self.staff)
        resp = self.client.patch(
            f"/api/admin/users/{self.bob.id}/", {"is_staff": True}, format="json"
        )
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)
        self.bob.refresh_from_db()
        self.assertFalse(self.bob.is_staff)

    def test_staff_cannot_promote_themselves(self):
        self.client.force_authenticate(self.staff)
        resp = self.client.patch(
            f"/api/admin/users/{self.staff.id}/",
            {"is_superuser": True}, format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_staff_cannot_delete_users(self):
        self.client.force_authenticate(self.staff)
        resp = self.client.delete(f"/api/admin/users/{self.bob.id}/")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(User.objects.filter(id=self.bob.id).exists())

    def test_superuser_can_promote(self):
        self.client.force_authenticate(self.root)
        resp = self.client.patch(
            f"/api/admin/users/{self.bob.id}/", {"is_staff": True}, format="json"
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.bob.refresh_from_db()
        self.assertTrue(self.bob.is_staff)

    def test_is_superuser_stays_read_only_even_for_superusers(self):
        self.client.force_authenticate(self.root)
        self.client.patch(
            f"/api/admin/users/{self.bob.id}/", {"is_superuser": True}, format="json"
        )
        self.bob.refresh_from_db()
        self.assertFalse(self.bob.is_superuser)

    def test_plain_member_gets_nothing(self):
        self.client.force_authenticate(self.alice)
        self.assertEqual(
            self.client.get("/api/admin/users/").status_code,
            status.HTTP_403_FORBIDDEN,
        )

    # L2 — no more password-less account creation
    def test_user_creation_via_the_api_is_not_allowed(self):
        self.client.force_authenticate(self.root)
        resp = self.client.post(
            "/api/admin/users/", {"username": "ghost"}, format="json"
        )
        self.assertEqual(resp.status_code, status.HTTP_405_METHOD_NOT_ALLOWED)

    def test_staff_can_still_manage_the_catalogue(self):
        """The split must not take away what staff are for."""
        self.client.force_authenticate(self.staff)
        resp = self.client.patch(
            f"/api/books/{self.book.id}/", {"title": "Edited"}, format="json"
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
