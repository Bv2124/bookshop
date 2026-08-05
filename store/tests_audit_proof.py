"""TEMPORARY proof-of-bug tests for the auth/security audit.

Each test asserts the *vulnerable* behaviour so a pass == the bug is real.
Delete this file once the findings are triaged.
"""
from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.base import ContentFile
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .models import Author, Book, Purchase, Review

User = get_user_model()
PDF_BYTES = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


class AuditProofTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.alice = User.objects.create_user("alice", password="alicepass123!")
        self.bob = User.objects.create_user("bob", password="bobpass123!")
        self.author = Author.objects.create(name="A")
        self.book = Book.objects.create(
            title="Owned", author=self.author, price=Decimal("100"),
            published=date.today(),
        )
        self.other = Book.objects.create(
            title="NotOwned", author=self.author, price=Decimal("100"),
            published=date.today(),
        )
        # Alice owns self.book only.
        Purchase.objects.create(user=self.alice, book=self.book, price_paid=Decimal("100"))

    # --- F1: any authenticated user can DELETE anyone's review -------------
    def test_any_user_can_delete_another_users_review(self):
        review = Review.objects.create(user=self.alice, book=self.book, rating=5)
        self.client.force_authenticate(self.bob)  # Bob owns nothing
        resp = self.client.delete(f"/api/reviews/{review.id}/")
        self.assertEqual(resp.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Review.objects.filter(id=review.id).exists())

    # --- F2: review can be re-pointed at a book the user does not own ------
    def test_user_can_move_own_review_to_unowned_book(self):
        review = Review.objects.create(user=self.alice, book=self.book, rating=5)
        self.client.force_authenticate(self.alice)
        resp = self.client.patch(
            f"/api/reviews/{review.id}/", {"book": self.other.id}, format="json"
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        review.refresh_from_db()
        self.assertEqual(review.book_id, self.other.id)  # review on an unowned book

    # --- F3: deactivated user's token still streams protected media --------
    def test_deactivated_user_token_still_streams_pdf(self):
        self.book.pdf_file.save("p.pdf", ContentFile(PDF_BYTES), save=True)
        token = Token.objects.create(user=self.alice)
        self.alice.is_active = False
        self.alice.save(update_fields=["is_active"])

        # Header auth is correctly rejected by DRF (is_active check).
        hdr = self.client.get(
            f"/api/books/{self.book.id}/file/", HTTP_AUTHORIZATION=f"Token {token.key}"
        )
        self.assertEqual(hdr.status_code, status.HTTP_401_UNAUTHORIZED)

        # ...but the ?token= path bypasses that check entirely.
        qs = self.client.get(f"/api/books/{self.book.id}/file/?token={token.key}")
        self.assertEqual(qs.status_code, status.HTTP_200_OK)
        self.assertEqual(b"".join(qs.streaming_content), PDF_BYTES)

    # --- F4: bookmark can be re-pointed at an unowned book -----------------
    def test_user_can_move_bookmark_to_unowned_book(self):
        self.client.force_authenticate(self.alice)
        created = self.client.post(
            "/api/bookmarks/", {"book": self.book.id, "page": 1}, format="json"
        )
        self.assertEqual(created.status_code, status.HTTP_201_CREATED)
        bid = created.data["id"]
        resp = self.client.patch(
            f"/api/bookmarks/{bid}/", {"book": self.other.id}, format="json"
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["book"], self.other.id)

    # --- F5: no email uniqueness at registration ---------------------------
    def test_duplicate_email_registration_allowed(self):
        first = self.client.post(
            "/api/auth/register/",
            {"username": "u1", "email": "dupe@example.com", "password": "Str0ngPass!x9"},
            format="json",
        )
        second = self.client.post(
            "/api/auth/register/",
            {"username": "u2", "email": "dupe@example.com", "password": "Str0ngPass!x9"},
            format="json",
        )
        self.assertEqual(first.status_code, status.HTTP_201_CREATED)
        self.assertEqual(second.status_code, status.HTTP_201_CREATED)
        self.assertEqual(User.objects.filter(email="dupe@example.com").count(), 2)

    # --- F6: no password-change / reset endpoint exists --------------------
    def test_no_password_change_endpoint(self):
        self.client.force_authenticate(self.alice)
        for path in (
            "/api/auth/password/change/",
            "/api/auth/password/reset/",
            "/api/auth/change-password/",
        ):
            self.assertEqual(
                self.client.post(path, {}, format="json").status_code,
                status.HTTP_404_NOT_FOUND,
            )
