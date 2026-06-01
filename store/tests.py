"""API test suite for the critical paths: auth, purchase/ownership, protected
media, progress, reviews. Run with:  python manage.py test
"""
from datetime import date

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .models import Author, Book, Purchase, Review

User = get_user_model()

PDF_BYTES = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


class BaseAPITest(APITestCase):
    def setUp(self):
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
    def test_register_returns_token_and_user(self):
        r = self.client.post("/api/auth/register/", {
            "username": "newbie", "email": "n@e.com", "password": "Str0ngPass!42",
        }, format="json")
        self.assertEqual(r.status_code, status.HTTP_201_CREATED)
        self.assertIn("token", r.data)
        self.assertEqual(r.data["user"]["username"], "newbie")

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


class PurchaseTests(BaseAPITest):
    def test_purchase_requires_auth(self):
        r = self.client.post(f"/api/books/{self.book.id}/purchase/")
        self.assertEqual(r.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_purchase_grants_ownership_and_appears_in_library(self):
        self.auth(self.alice)
        r = self.client.post(f"/api/books/{self.book.id}/purchase/")
        self.assertEqual(r.status_code, status.HTTP_201_CREATED)
        lib = self.client.get("/api/library/")
        self.assertEqual([e["book"]["id"] for e in lib.data], [self.book.id])

    def test_cannot_purchase_twice(self):
        self.auth(self.alice)
        self.client.post(f"/api/books/{self.book.id}/purchase/")
        again = self.client.post(f"/api/books/{self.book.id}/purchase/")
        self.assertEqual(again.status_code, status.HTTP_400_BAD_REQUEST)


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

    def test_pdf_served_to_owner_via_token_query(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        token, _ = Token.objects.get_or_create(user=self.alice)
        r = self.client.get(f"{self.url(self.book)}?token={token.key}")
        self.assertEqual(r.status_code, status.HTTP_200_OK)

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
