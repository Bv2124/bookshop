"""TEMPORARY proof-of-bug tests (QA audit). Deleted after the run.

Each test asserts the SECURE / CORRECT behaviour, so a FAILURE proves the bug.
raise_request_exception=False makes an unhandled 500 come back as a response
(status 500) instead of re-raising inside the test.
"""
from rest_framework import status

from .models import Author, Collection, CollectionItem, Purchase
from .tests import BaseAPITest


class DuplicateAuthorName500(BaseAPITest):
    def test_book_create_with_duplicate_author_name(self):
        Author.objects.create(name="Dup Name")
        Author.objects.create(name="Dup Name")  # name is not unique -> allowed
        self.auth(self.staff)
        self.client.raise_request_exception = False
        r = self.client.post("/api/books/", {
            "title": "New Book", "author_name": "Dup Name", "price": "5.00",
            "published": "2024-01-01", "is_published": True,
        }, format="json")
        self.assertNotEqual(r.status_code, 500,
                            "BUG: get_or_create on non-unique author name 500s")


class NonNumericBookFilter500(BaseAPITest):
    def test_reviews_filter_book_abc(self):
        self.logout()  # anonymous can hit /api/reviews/ (IsAuthenticatedOrReadOnly)
        self.client.raise_request_exception = False
        r = self.client.get("/api/reviews/?book=abc")
        self.assertNotEqual(r.status_code, 500,
                            "BUG: ?book=<non-numeric> 500s (anonymous-triggerable)")


class DuplicateReview500(BaseAPITest):
    def test_second_review_same_book(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)
        self.client.raise_request_exception = False
        r1 = self.client.post("/api/reviews/",
                              {"book": self.book.id, "rating": 5, "comment": "a"}, format="json")
        r2 = self.client.post("/api/reviews/",
                              {"book": self.book.id, "rating": 4, "comment": "b"}, format="json")
        self.assertNotEqual(r2.status_code, 500,
                            f"BUG: duplicate review 500s (r1={r1.status_code}, r2={r2.status_code})")


class CollectionDuplicateBookIds(BaseAPITest):
    def test_duplicate_book_ids_causes_500_and_data_loss(self):
        self.auth(self.staff)
        col = Collection.objects.create(title="Bundle", price="0")
        CollectionItem.objects.create(collection=col, book=self.book, position=0)
        CollectionItem.objects.create(collection=col, book=self.video_book, position=1)
        self.assertEqual(col.items.count(), 2)
        self.client.raise_request_exception = False
        r = self.client.patch(
            f"/api/collections/{col.slug}/",
            {"book_ids": [self.book.id, self.book.id, self.video_book.id]},
            format="json",
        )
        col.refresh_from_db()
        self.assertNotEqual(r.status_code, 500,
                            "BUG: duplicate book_ids 500s")
        self.assertEqual(col.items.count(), 2,
                         f"BUG: collection books wiped (now {col.items.count()}) on failed write")


class AuthorDeleteCascade(BaseAPITest):
    def test_deleting_author_destroys_paid_ownership(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.staff)
        self.client.raise_request_exception = False
        self.client.delete(f"/api/authors/{self.author.id}/")
        self.assertTrue(
            Purchase.objects.filter(user=self.alice, book=self.book).exists(),
            "BUG: deleting an author cascade-deleted a user's PAID Purchase.",
        )


class ProgressUnbounded(BaseAPITest):
    def test_percent_over_100_rejected(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)
        r = self.client.put(
            f"/api/books/{self.book.id}/progress/", {"percent": 500}, format="json"
        )
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST,
                         f"BUG: percent=500 accepted (status {r.status_code})")
