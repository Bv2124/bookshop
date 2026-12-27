"""Product features: categories + filters, social proof, wishlist, free samples,
promo codes, library search/sort, certificates, streaks, analytics events, Google
sign-in and the sitemap feed."""
import hashlib
import hmac
import io
import json
from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.db import IntegrityError, connection, transaction
from django.test import override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from PIL import Image
from rest_framework import status
from rest_framework.authtoken.models import Token

from . import activity, analytics, commerce, google_auth, payments, promos, samples
from .models import (
    AnalyticsEvent,
    Book,
    Category,
    Certificate,
    Collection,
    CollectionItem,
    CollectionPurchase,
    EarningEntry,
    EmailVerification,
    Payment,
    Publisher,
    PromoCode,
    PromoRedemption,
    Purchase,
    ReadingActivity,
    ReadingProgress,
    Review,
    WishlistItem,
)
from .tests import RZP_KEYS, BaseAPITest
from .tests_quizzes import make_quiz

User = get_user_model()


def pdf_bytes(pages: int) -> bytes:
    """A real multi-page PDF (one coloured page each) made with Pillow."""
    imgs = [Image.new("RGB", (120, 160), (i * 20 % 255, 80, 160)) for i in range(pages)]
    buf = io.BytesIO()
    imgs[0].save(buf, "PDF", save_all=True, append_images=imgs[1:])
    return buf.getvalue()


def page_count(data: bytes) -> int:
    from pypdf import PdfReader

    return len(PdfReader(io.BytesIO(data)).pages)


class FeatureBase(BaseAPITest):
    def make_book(self, title, price="5.00", **kw):
        kw.setdefault("is_published", True)
        kw.setdefault("author", self.author)
        return Book.objects.create(title=title, price=price, published=date(2024, 1, 1), **kw)


# ===========================================================================
# 1. Categories + filters
# ===========================================================================

class CategoryTests(FeatureBase):
    def setUp(self):
        super().setUp()
        self.edu = Category.objects.create(name="Education", sort_order=2)
        self.thr = Category.objects.create(name="Thriller", sort_order=1)
        self.empty = Category.objects.create(name="Empty", sort_order=3)
        self.b_edu = self.make_book("Edu Book", price="0.00", category=self.edu)
        self.b_edu.pdf_file.save("e.pdf", ContentFile(pdf_bytes(3)), save=True)
        self.b_thr = self.make_book("Thriller Book", price="12.00", category=self.thr)
        self.b_thr.audio_file.save("a.mp3", ContentFile(b"ID3" + b"\0" * 50), save=True)
        self.b_vid = self.make_book("Video Book", price="30.00", category=self.edu,
                                    video_url="https://example.com/v.mp4")
        self.b_draft = self.make_book("Hidden", category=self.thr, is_published=False)

    def titles(self, query=""):
        r = self.client.get(f"/api/books/?{query}")
        self.assertEqual(r.status_code, 200, r.data)
        return {b["title"] for b in r.data["results"]}

    def test_slug_is_generated_and_unique(self):
        again = Category.objects.create(name="Education")
        self.assertEqual(self.edu.slug, "education")
        self.assertEqual(again.slug, "education-2")

    def test_categories_endpoint_counts_published_books_and_is_ordered(self):
        r = self.client.get("/api/categories/")
        self.assertEqual(r.status_code, 200)
        self.assertIsInstance(r.data, list)  # not paginated
        self.assertEqual([c["slug"] for c in r.data], ["thriller", "education", "empty"])
        counts = {c["slug"]: c["book_count"] for c in r.data}
        self.assertEqual(counts, {"thriller": 1, "education": 2, "empty": 0})  # draft not counted
        self.assertEqual(set(r.data[0]), {"id", "name", "slug", "parent", "book_count"})
        self.assertIn("public", r["Cache-Control"])

    def test_books_expose_category(self):
        row = next(b for b in self.client.get("/api/books/").data["results"] if b["id"] == self.b_edu.id)
        self.assertEqual(row["category"], {"id": self.edu.id, "name": "Education", "slug": "education"})
        plain = next(b for b in self.client.get("/api/books/").data["results"] if b["id"] == self.book.id)
        self.assertIsNone(plain["category"])
        detail = self.client.get(f"/api/books/{self.b_thr.id}/")
        self.assertEqual(detail.data["category"]["slug"], "thriller")

    def test_filter_by_category(self):
        self.assertEqual(self.titles("category=education"), {"Edu Book", "Video Book"})
        self.assertEqual(self.titles("category=nope"), set())

    def test_subcategories_nest_one_level_and_roll_up_into_the_parent(self):
        sci = Category.objects.create(name="Science", parent=self.edu, sort_order=1)
        b_sci = self.make_book("Science Book", category=sci)
        make_draft = self.make_book("Draft Science", category=sci, is_published=False)
        self.assertEqual(str(sci), "Education › Science")
        # A parent shelf lists its own books plus its sub-categories'; a sub-category only its own.
        self.assertEqual(self.titles("category=education"), {"Edu Book", "Video Book", "Science Book"})
        self.assertEqual(self.titles("category=science"), {"Science Book"})
        rows = {c["slug"]: c for c in self.client.get("/api/categories/").data}
        self.assertEqual(rows["science"]["parent"], "education")
        self.assertEqual(rows["science"]["book_count"], 1)  # draft not counted
        self.assertIsNone(rows["education"]["parent"])
        self.assertEqual(rows["education"]["book_count"], 3)  # 2 own + 1 from Science
        # Books still expose only their own (most specific) category.
        row = next(b for b in self.client.get("/api/books/").data["results"] if b["id"] == b_sci.id)
        self.assertEqual(row["category"]["slug"], "science")
        self.assertIsNotNone(make_draft)

    def test_category_hierarchy_is_limited_to_two_levels(self):
        sci = Category.objects.create(name="Science", parent=self.edu)
        with self.assertRaises(ValidationError):
            Category(name="Physics", parent=sci).full_clean()  # a sub-category can't be a parent
        with self.assertRaises(ValidationError):
            self.edu.parent = self.thr
            self.edu.full_clean()  # a category that has children must stay top-level
        self.edu.refresh_from_db()
        own = Category.objects.create(name="Solo")
        own.parent = own
        with self.assertRaises(ValidationError):
            own.full_clean()

    def test_deleting_a_parent_keeps_its_sub_categories_and_books(self):
        sci = Category.objects.create(name="Science", parent=self.edu)
        book = self.make_book("Science Book", category=sci)
        self.edu.delete()
        sci.refresh_from_db()
        book.refresh_from_db()
        self.assertIsNone(sci.parent_id)
        self.assertEqual(book.category_id, sci.id)

    def test_filter_by_format(self):
        self.assertEqual(self.titles("format=pdf"), {"Edu Book", "Owned Title"})
        self.assertEqual(self.titles("format=audio"), {"Thriller Book"})
        self.assertEqual(self.titles("format=video"), {"Video Book", "Video Title"})
        self.assertEqual(self.client.get("/api/books/?format=epub").status_code, 400)

    def test_filter_by_several_formats_is_an_or(self):
        self.assertEqual(
            self.titles("format=audio,video"), {"Thriller Book", "Video Book", "Video Title"}
        )
        # Order, case, spaces and repeats don't matter; a single value still works.
        self.assertEqual(self.titles("format=VIDEO, audio,audio"), self.titles("format=audio,video"))
        self.assertEqual(
            self.titles("format=pdf,audio,video"),
            {"Edu Book", "Owned Title", "Thriller Book", "Video Book", "Video Title"},
        )
        # Unknown entries in a list are ignored; nothing known at all is still a 400.
        self.assertEqual(self.titles("format=audio,epub"), {"Thriller Book"})
        self.assertEqual(self.titles("format=audio,"), {"Thriller Book"})
        self.assertEqual(self.client.get("/api/books/?format=epub,mobi").status_code, 400)
        self.assertEqual(self.client.get("/api/books/?format=,").status_code, 400)
        # Combines with the other filters as an AND.
        self.assertEqual(self.titles("format=audio,video&category=education"), {"Video Book"})

    def test_filter_by_price(self):
        self.assertEqual(self.titles("price=free"), {"Edu Book"})
        self.assertIn("Thriller Book", self.titles("price=paid"))
        self.assertNotIn("Edu Book", self.titles("price=paid"))
        self.assertEqual(self.titles("min_price=10&max_price=20"), {"Thriller Book"})
        self.assertEqual(self.titles("min_price=30"), {"Video Book"})
        self.assertEqual(self.client.get("/api/books/?min_price=abc").status_code, 400)
        self.assertEqual(self.client.get("/api/books/?price=cheap").status_code, 400)

    def test_filter_by_publisher_and_combination(self):
        pub = Publisher.objects.create(user=self.bob, display_name="Pub Co", status="approved")
        Book.objects.filter(pk=self.b_thr.pk).update(publisher=pub)
        self.assertEqual(self.titles("publisher=pub-co"), {"Thriller Book"})
        self.assertEqual(self.titles("publisher=pub-co&category=education"), set())
        self.assertEqual(self.titles("publisher=pub-co&format=audio&price=paid"), {"Thriller Book"})

    def test_existing_filters_and_search_still_work(self):
        self.assertEqual(self.titles("has_pdf=1"), {"Edu Book", "Owned Title"})
        self.assertEqual(self.titles("search=thriller"), {"Thriller Book"})

    def test_admin_can_set_category_and_sample_pages(self):
        self.auth(self.staff)
        r = self.client.patch(
            f"/api/books/{self.book.id}/", {"category": self.edu.id, "sample_pages": 3}, format="json"
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.book.refresh_from_db()
        self.assertEqual((self.book.category_id, self.book.sample_pages), (self.edu.id, 3))

    def test_deleting_a_category_keeps_its_books(self):
        self.thr.delete()
        self.b_thr.refresh_from_db()
        self.assertIsNone(self.b_thr.category_id)

    def test_list_query_count_is_constant_with_categories(self):
        self.auth(self.alice)
        self.client.get("/api/books/")  # warm the (cached) category lookup
        with CaptureQueriesContext(connection) as small:
            self.client.get("/api/books/")
        for i in range(8):
            self.make_book(f"More {i}", category=self.edu)
        with CaptureQueriesContext(connection) as large:
            self.client.get("/api/books/")
        self.assertEqual(len(small), len(large))


class PublisherCategoryTests(FeatureBase):
    def test_publisher_can_set_category_and_sample_pages(self):
        pub = Publisher.objects.create(user=self.bob, display_name="Pub Co", status="approved")
        cat = Category.objects.create(name="Kids")
        self.auth(self.bob)
        r = self.client.post(
            "/api/publisher/books/",
            {"title": "My Book", "author_name": "Me", "price": "5.00",
             "category": cat.id, "sample_pages": 2},
            format="json",
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data["category"], r.data["sample_pages"]), (cat.id, 2))
        r = self.client.patch(f"/api/publisher/books/{r.data['id']}/", {"category": None}, format="json")
        self.assertIsNone(r.data["category"])
        self.assertEqual(pub.books.count(), 1)


# ===========================================================================
# 2. Social proof
# ===========================================================================

class SocialProofTests(FeatureBase):
    def test_review_and_reader_counts_in_list_and_detail(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        Purchase.objects.create(user=self.bob, book=self.book, price_paid="9.99")
        Review.objects.create(user=self.alice, book=self.book, rating=4)
        Review.objects.create(user=self.bob, book=self.book, rating=5)
        row = next(b for b in self.client.get("/api/books/").data["results"] if b["id"] == self.book.id)
        self.assertEqual((row["review_count"], row["readers_count"], row["average_rating"]), (2, 2, 4.5))
        quiet = next(b for b in self.client.get("/api/books/").data["results"] if b["id"] == self.video_book.id)
        self.assertEqual((quiet["review_count"], quiet["readers_count"]), (0, 0))
        detail = self.client.get(f"/api/books/{self.book.id}/").data
        self.assertEqual((detail["review_count"], detail["readers_count"]), (2, 2))

    def test_counts_add_no_per_row_queries_anywhere(self):
        def books(n):
            for i in range(n):
                b = self.make_book(f"S{n}-{i}")
                Purchase.objects.create(user=self.bob, book=b, price_paid="1.00")
                Review.objects.create(user=self.bob, book=b, rating=3)
                Collection.objects.get_or_create(title="C", defaults={"is_open": True})
                CollectionItem.objects.create(collection=Collection.objects.get(title="C"), book=b)

        self.auth(self.alice)
        paths = ["/api/books/", "/api/authors/", "/api/library/", "/api/collections/c/"]
        books(2)
        small = {}
        for path in paths:
            with CaptureQueriesContext(connection) as ctx:
                self.assertEqual(self.client.get(path).status_code, 200, path)
            small[path] = len(ctx)
        books(7)
        for path in paths:
            with CaptureQueriesContext(connection) as ctx:
                self.client.get(path)
            self.assertEqual(len(ctx), small[path], path)


# ===========================================================================
# 3. Wishlist
# ===========================================================================

class WishlistTests(FeatureBase):
    def test_requires_login(self):
        self.assertEqual(self.client.get("/api/wishlist/").status_code, 401)
        self.assertEqual(self.client.post("/api/wishlist/", {"book": self.book.id}, format="json").status_code, 401)

    def test_add_is_idempotent_and_listed_newest_first(self):
        self.auth(self.alice)
        first = self.client.post("/api/wishlist/", {"book": self.book.id}, format="json")
        self.assertEqual(first.status_code, 201)
        again = self.client.post("/api/wishlist/", {"book": self.book.id}, format="json")
        self.assertEqual(again.status_code, 200)
        self.client.post("/api/wishlist/", {"book": self.video_book.id}, format="json")
        self.assertEqual(WishlistItem.objects.filter(user=self.alice).count(), 2)
        r = self.client.get("/api/wishlist/")
        self.assertEqual(set(r.data), {"count", "next", "previous", "results"})
        self.assertEqual([b["id"] for b in r.data["results"]], [self.video_book.id, self.book.id])
        self.assertTrue(all(b["in_wishlist"] for b in r.data["results"]))
        self.assertIn("private", r["Cache-Control"])
        self.assertIn("average_rating", r.data["results"][0])  # BookListSerializer rows

    def test_in_wishlist_flag_on_list_and_detail(self):
        self.auth(self.alice)
        self.client.post("/api/wishlist/", {"book": self.book.id}, format="json")
        rows = {b["id"]: b for b in self.client.get("/api/books/").data["results"]}
        self.assertTrue(rows[self.book.id]["in_wishlist"])
        self.assertFalse(rows[self.video_book.id]["in_wishlist"])
        self.assertTrue(self.client.get(f"/api/books/{self.book.id}/").data["in_wishlist"])
        self.logout()
        self.assertFalse(self.client.get(f"/api/books/{self.book.id}/").data["in_wishlist"])
        # another user's list is separate
        self.auth(self.bob)
        self.assertFalse(self.client.get(f"/api/books/{self.book.id}/").data["in_wishlist"])

    def test_delete_removes_and_is_idempotent(self):
        self.auth(self.alice)
        self.client.post("/api/wishlist/", {"book": self.book.id}, format="json")
        self.assertEqual(self.client.delete(f"/api/wishlist/{self.book.id}/").status_code, 204)
        self.assertEqual(self.client.delete(f"/api/wishlist/{self.book.id}/").status_code, 204)
        self.assertEqual(self.client.get("/api/wishlist/").data["count"], 0)

    def test_cannot_wishlist_unpublished_owned_or_unknown(self):
        self.auth(self.alice)
        r = self.client.post("/api/wishlist/", {"book": self.draft.id}, format="json")
        self.assertEqual(r.status_code, 400)
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        r = self.client.post("/api/wishlist/", {"book": self.book.id}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("already have", str(r.data["book"]))
        for bad in ({"book": 99999}, {"book": "x"}, {}):
            self.assertEqual(self.client.post("/api/wishlist/", bad, format="json").status_code, 400)

    def test_staff_can_still_save_books(self):
        self.auth(self.staff)
        self.assertEqual(
            self.client.post("/api/wishlist/", {"book": self.book.id}, format="json").status_code, 201
        )

    def test_unique_per_user_book_in_the_database(self):
        WishlistItem.objects.create(user=self.alice, book=self.book)
        with self.assertRaises(IntegrityError), transaction.atomic():
            WishlistItem.objects.create(user=self.alice, book=self.book)

    def test_unpublished_later_drops_off_the_list(self):
        WishlistItem.objects.create(user=self.alice, book=self.video_book)
        Book.objects.filter(pk=self.video_book.pk).update(is_published=False)
        self.auth(self.alice)
        self.assertEqual(self.client.get("/api/wishlist/").data["count"], 0)

    def test_list_query_count_is_constant(self):
        self.auth(self.alice)
        for i in range(2):
            WishlistItem.objects.create(user=self.alice, book=self.make_book(f"W{i}"))
        with CaptureQueriesContext(connection) as small:
            self.client.get("/api/wishlist/")
        for i in range(8):
            WishlistItem.objects.create(user=self.alice, book=self.make_book(f"X{i}"))
        with CaptureQueriesContext(connection) as large:
            self.client.get("/api/wishlist/")
        self.assertEqual(len(small), len(large))


# ===========================================================================
# 4. Free sample
# ===========================================================================

class SampleTests(FeatureBase):
    def test_sample_range_starts_where_asked_and_stays_full_length(self):
        self.assertEqual(list(samples.sample_range(1, 3, 10)), [0, 1, 2])
        self.assertEqual(list(samples.sample_range(4, 3, 10)), [3, 4, 5])
        self.assertEqual(list(samples.sample_range(99, 3, 10)), [7, 8, 9])
        self.assertEqual(list(samples.sample_range(5, 50, 4)), [1, 2, 3])
        self.assertEqual(list(samples.sample_range(2, 0, 10)), [])

    def sample_book(self, pages=8, sample_pages=3, **kw):
        book = self.make_book(f"Sampled {pages}/{sample_pages}", sample_pages=sample_pages, **kw)
        book.pdf_file.save("s.pdf", ContentFile(pdf_bytes(pages)), save=True)
        return book

    def get(self, book):
        return self.client.get(f"/api/books/{book.id}/sample/")

    def test_anonymous_gets_only_the_first_pages(self):
        book = self.sample_book(pages=8, sample_pages=3)
        r = self.get(book)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "application/pdf")
        self.assertEqual(page_count(r.content), 3)
        self.assertTrue(r.content.startswith(b"%PDF"))
        self.assertLess(len(r.content), book.pdf_file.size)
        self.assertEqual(r["Content-Disposition"].split(";")[0], "inline")
        self.assertEqual(r["X-Content-Type-Options"], "nosniff")
        self.assertEqual(r["Cache-Control"], "public, max-age=3600")

    def test_never_the_whole_book(self):
        book = self.sample_book(pages=4, sample_pages=50)
        self.assertEqual(page_count(self.get(book).content), 3)  # total - 1
        two = self.sample_book(pages=2, sample_pages=5)
        self.assertEqual(page_count(self.get(two).content), 1)

    def test_one_page_zero_unpublished_and_no_pdf_are_404(self):
        self.assertEqual(self.get(self.sample_book(pages=1, sample_pages=5)).status_code, 404)
        self.assertEqual(self.get(self.sample_book(pages=6, sample_pages=0)).status_code, 404)
        self.assertEqual(self.get(self.sample_book(pages=6, sample_pages=2, is_published=False)).status_code, 404)
        self.assertEqual(self.get(self.video_book).status_code, 404)
        self.assertEqual(self.client.get("/api/books/99999/sample/").status_code, 404)

    def test_corrupt_pdf_is_a_404_not_a_500(self):
        # the shared fixture book's "PDF" is a stub that isn't a parseable document
        self.assertEqual(self.get(self.book).status_code, 404)

    def test_result_is_cached(self):
        book = self.sample_book()
        with patch.object(samples, "_render", wraps=samples._render) as render:
            first, second = self.get(book), self.get(book)
        self.assertEqual(first.content, second.content)
        self.assertEqual(render.call_count, 1)

    def test_changing_the_file_or_page_count_busts_the_cache(self):
        book = self.sample_book(pages=8, sample_pages=3)
        self.assertEqual(page_count(self.get(book).content), 3)
        book.sample_pages = 5
        book.save()
        self.assertEqual(page_count(self.get(book).content), 5)

    def test_works_for_a_signed_in_user_and_flags_are_exposed(self):
        book = self.sample_book(pages=6, sample_pages=2)
        self.auth(self.alice)
        self.assertEqual(self.get(book).status_code, 200)
        detail = self.client.get(f"/api/books/{book.id}/").data
        self.assertTrue(detail["has_sample"])
        self.assertEqual(detail["sample_pages"], 2)
        off = self.sample_book(pages=6, sample_pages=0)
        self.assertFalse(self.client.get(f"/api/books/{off.id}/").data["has_sample"])
        self.assertFalse(self.client.get(f"/api/books/{self.video_book.id}/").data["has_sample"])

    def test_throttled_per_ip(self):
        book = self.sample_book()
        with patch.dict(
            "rest_framework.throttling.ScopedRateThrottle.THROTTLE_RATES", {"sample": "3/min"}
        ):
            codes = [self.get(book).status_code for _ in range(5)]
        self.assertEqual(codes, [200, 200, 200, 429, 429])

    def test_uses_storage_open_so_remote_storage_works(self):
        book = self.sample_book(pages=6, sample_pages=2)
        opened = []
        storage = book.pdf_file.storage
        real_open = storage.open

        def spy(name, mode="rb"):
            opened.append(name)
            return real_open(name, mode)

        with patch.object(type(storage), "open", side_effect=spy):
            self.assertEqual(self.get(book).status_code, 200)
        self.assertEqual(opened, [book.pdf_file.name])

    def test_sample_page_count_helper(self):
        self.assertEqual(samples.sample_page_count(5, 100), 5)
        self.assertEqual(samples.sample_page_count(5, 3), 2)
        self.assertEqual(samples.sample_page_count(5, 1), 0)
        self.assertEqual(samples.sample_page_count(0, 10), 0)


# ===========================================================================
# 5. Promo codes
# ===========================================================================

def sign(order_id, payment_id):
    return hmac.new(
        RZP_KEYS["RAZORPAY_KEY_SECRET"].encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256
    ).hexdigest()


class PromoBase(FeatureBase):
    def setUp(self):
        super().setUp()
        self.book100 = self.make_book("Hundred", price="100.00")

    def code(self, code="SAVE20", **kw):
        kw.setdefault("percent_off", 20 if "amount_off" not in kw else None)
        return PromoCode.objects.create(code=code, **kw)

    def validate(self, book, code="SAVE20", kind="book", ref=None):
        return self.client.post(
            "/api/promo/validate/",
            {"code": code, "type": kind, "id": str(ref if ref is not None else book.id)},
            format="json",
        )


@override_settings(PAYMENTS_DEV_CHECKOUT=True)
class PromoValidateTests(PromoBase):
    def test_percent_discount(self):
        self.code(percent_off=20)
        self.auth(self.alice)
        r = self.validate(self.book100)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(
            {k: r.data[k] for k in ("valid", "code", "discount", "original", "final")},
            {"valid": True, "code": "SAVE20", "discount": "20.00", "original": "100.00", "final": "80.00"},
        )

    def test_flat_discount_is_capped_at_the_price(self):
        self.code("FLAT30", percent_off=None, amount_off=Decimal("30"))
        self.code("HUGE", percent_off=None, amount_off=Decimal("500"))
        self.auth(self.alice)
        self.assertEqual(self.validate(self.book100, "flat30").data["final"], "70.00")
        r = self.validate(self.book100, "HUGE")
        self.assertEqual((r.data["discount"], r.data["final"]), ("100.00", "0.00"))

    def test_rounding_is_half_up_to_the_paisa(self):
        b = self.make_book("Odd", price="9.99")
        self.code(percent_off=15)
        self.auth(self.alice)
        r = self.validate(b)  # 9.99 * 15% = 1.4985 -> 1.50
        self.assertEqual((r.data["discount"], r.data["final"]), ("1.50", "8.49"))

    def test_codes_are_case_insensitive_and_unique(self):
        self.code("Summer")
        self.assertEqual(PromoCode.objects.get().code, "SUMMER")
        with self.assertRaises(IntegrityError), transaction.atomic():
            PromoCode.objects.create(code="summer", percent_off=5)
        self.auth(self.alice)
        self.assertEqual(self.validate(self.book100, "  sUmMeR ").status_code, 200)

    def test_requires_login_and_is_throttled(self):
        self.code()
        self.assertEqual(self.validate(self.book100).status_code, 401)
        self.auth(self.alice)
        with patch.dict(
            "rest_framework.throttling.ScopedRateThrottle.THROTTLE_RATES", {"promo": "2/min"}
        ):
            codes = [self.validate(self.book100, "nope").status_code for _ in range(4)]
        self.assertEqual(codes, [400, 400, 429, 429])

    def test_specific_rejections(self):
        self.auth(self.alice)
        now = timezone.now()
        cases = {
            "EXPIRED": ({"valid_until": now - timedelta(days=1)}, "expired"),
            "FUTURE": ({"valid_from": now + timedelta(days=1)}, "not_started"),
            "OFF": ({"active": False}, "invalid"),
            "BIG": ({"min_amount": Decimal("500")}, "min_amount"),
            "BOOKSONLY": ({"applies_to": "collections"}, "not_applicable"),
            "OTHER": ({"book": self.book}, "not_applicable"),
        }
        for code, (kw, reason) in cases.items():
            self.code(code, **kw)
            r = self.validate(self.book100, code)
            self.assertEqual(r.status_code, 400, code)
            self.assertEqual((r.data["valid"], r.data["code"]), (False, reason), code)
            self.assertTrue(r.data["detail"])
        r = self.validate(self.book100, "DOESNOTEXIST")
        self.assertEqual((r.status_code, r.data["code"]), (400, "invalid"))

    def test_used_up_and_already_used_by_you(self):
        promo = self.code(max_redemptions=1)
        other = self.make_book("Other", price="50.00")
        Payment.objects.create(
            user=self.bob, kind="book", book=other, amount="40.00", gateway="dev",
            gateway_order_id="o1", status="paid", promo=promo, promo_code="SAVE20",
        )
        PromoRedemption.objects.create(
            promo=promo, user=self.bob, payment=Payment.objects.get(), amount_discounted="10.00"
        )
        self.auth(self.alice)
        self.assertEqual(self.validate(self.book100).data["code"], "used_up")
        promo.max_redemptions = None
        promo.save()
        self.auth(self.bob)
        self.assertEqual(self.validate(self.book100).data["code"], "already_used")  # per_user_limit=1
        promo.per_user_limit = 2
        promo.save()
        self.assertEqual(self.validate(self.book100).status_code, 200)

    def test_collection_by_slug_or_id_and_free_item(self):
        col = Collection.objects.create(title="Bundle", price="200.00")
        self.code()
        self.auth(self.alice)
        self.assertEqual(self.validate(col, kind="collection", ref=col.slug).data["final"], "160.00")
        self.assertEqual(self.validate(col, kind="collection", ref=col.id).data["final"], "160.00")
        free = self.make_book("Gratis", price="0.00")
        self.assertEqual(self.validate(free).data["code"], "not_applicable")
        self.assertEqual(self.validate(self.draft).status_code, 404)
        self.assertEqual(self.client.post("/api/promo/validate/", {"code": "x"}, format="json").status_code, 400)

    def test_validate_does_not_use_up_the_code(self):
        promo = self.code(max_redemptions=1)
        self.auth(self.alice)
        for _ in range(3):
            self.assertEqual(self.validate(self.book100).status_code, 200)
        self.assertEqual(promo.redemptions.count(), 0)


@override_settings(PAYMENTS_DEV_CHECKOUT=True)
class PromoCheckoutTests(PromoBase):
    def checkout(self, book, code=None, **extra):
        body = {"item_type": "book", "book_id": book.id, **extra}
        if code is not None:
            body["promo_code"] = code
        return self.client.post("/api/payments/checkout/", body, format="json")

    def verify(self, co):
        return self.client.post(
            "/api/payments/verify/", {"order_id": co.data["order_id"], "dev": True}, format="json"
        )

    def test_amount_is_recomputed_server_side_and_client_amount_ignored(self):
        self.code(percent_off=25)
        self.auth(self.alice)
        co = self.checkout(self.book100, "save20", amount="0.01", discount="99")
        self.assertEqual(co.status_code, 201, co.data)
        self.assertEqual(co.data["amount"], 7500)  # paise
        self.assertEqual(co.data["amount_display"], "75.00")
        self.assertEqual(
            (co.data["promo_code"], co.data["discount_display"], co.data["original_display"]),
            ("SAVE20", "25.00", "100.00"),
        )
        pay = Payment.objects.get(gateway_order_id=co.data["order_id"])
        self.assertEqual((pay.amount, pay.discount_amount, pay.promo.code), (Decimal("75.00"), Decimal("25.00"), "SAVE20"))
        # no redemption until it completes
        self.assertEqual(PromoRedemption.objects.count(), 0)

    def test_redemption_recorded_once_even_if_completed_twice(self):
        self.code()
        self.auth(self.alice)
        co = self.checkout(self.book100, "SAVE20")
        self.assertEqual(self.verify(co).status_code, 200)
        self.assertEqual(self.verify(co).status_code, 200)
        pay = Payment.objects.get(gateway_order_id=co.data["order_id"])
        commerce.complete_payment(pay, gateway_payment_id="pay_again")  # a webhook arriving late
        red = PromoRedemption.objects.get()
        self.assertEqual((red.user, red.payment, red.amount_discounted), (self.alice, pay, Decimal("20.00")))
        self.assertTrue(Purchase.objects.filter(user=self.alice, book=self.book100).exists())
        self.assertEqual(Purchase.objects.get(user=self.alice, book=self.book100).price_paid, Decimal("80.00"))
        # PaymentSerializer shows the promo
        listed = self.client.get("/api/payments/").data["results"][0]
        self.assertEqual((listed["promo_code"], listed["discount_amount"]), ("SAVE20", "20.00"))

    def test_bad_codes_fail_the_checkout_without_creating_a_payment(self):
        self.code("OLD", valid_until=timezone.now() - timedelta(days=1))
        self.auth(self.alice)
        for code, reason in (("OLD", "promo_expired"), ("NOPE", "promo_invalid")):
            r = self.checkout(self.book100, code)
            self.assertEqual(r.status_code, 400, code)
            self.assertEqual(r.data["code"], reason)
        self.assertEqual(Payment.objects.count(), 0)
        free = self.make_book("Gratis", price="0.00")
        self.code()
        r = self.checkout(free, "SAVE20")
        self.assertEqual((r.status_code, r.data["code"]), (400, "promo_not_applicable"))

    def test_no_code_or_blank_code_is_a_normal_checkout(self):
        self.auth(self.alice)
        self.assertEqual(self.checkout(self.book100, "").data["amount_display"], "100.00")

    def test_max_redemptions_race_unpaid_checkouts_hold_slots(self):
        promo = self.code(max_redemptions=1)
        self.auth(self.alice)
        first = self.checkout(self.book100, "SAVE20")
        self.assertEqual(first.status_code, 201)
        self.auth(self.bob)  # alice hasn't paid yet, but holds the only slot
        second = self.checkout(self.book100, "SAVE20")
        self.assertEqual((second.status_code, second.data["code"]), (400, "promo_used_up"))
        # alice's retry of the same item is the same payment, not a second use
        self.auth(self.alice)
        again = self.checkout(self.book100, "SAVE20")
        self.assertEqual(again.data["payment_id"], first.data["payment_id"])
        self.assertEqual(self.verify(first).status_code, 200)
        self.assertEqual(promo.redemptions.count(), 1)
        # slot released after the reservation window if never paid
        self.code("ONE", max_redemptions=1)
        self.auth(self.bob)
        co = self.checkout(self.book100, "ONE")
        self.assertEqual(co.status_code, 201)
        Payment.objects.filter(pk=co.data["payment_id"]).update(
            created_at=timezone.now() - promos.RESERVATION_WINDOW - timedelta(minutes=1)
        )
        self.auth(self.alice)
        self.assertEqual(self.checkout(self.make_book("Another", price="40.00"), "ONE").status_code, 201)

    def test_per_user_limit(self):
        self.code(per_user_limit=1)
        other = self.make_book("Other", price="40.00")
        self.auth(self.alice)
        self.assertEqual(self.verify(self.checkout(self.book100, "SAVE20")).status_code, 200)
        r = self.checkout(other, "SAVE20")
        self.assertEqual((r.status_code, r.data["code"]), (400, "promo_already_used"))
        self.auth(self.bob)  # another user is unaffected
        self.assertEqual(self.checkout(other, "SAVE20").status_code, 201)

    def test_per_user_limit_counts_unpaid_checkouts_for_other_items(self):
        self.code(per_user_limit=1)
        other = self.make_book("Other", price="40.00")
        self.auth(self.alice)
        self.assertEqual(self.checkout(self.book100, "SAVE20").status_code, 201)
        r = self.checkout(other, "SAVE20")  # can't start two discounted orders and pay both
        self.assertEqual(r.data["code"], "promo_already_used")

    def test_hundred_percent_off_completes_immediately_without_a_gateway_order(self):
        self.code("FREE100", percent_off=100)
        self.auth(self.alice)
        with override_settings(**RZP_KEYS), patch.object(payments, "_post") as post:
            co = self.checkout(self.book100, "free100")
        post.assert_not_called()
        self.assertEqual(co.status_code, 201, co.data)
        self.assertEqual((co.data["provider"], co.data["status"], co.data["amount"]), ("free", "paid", 0))
        pay = Payment.objects.get()
        self.assertEqual((pay.gateway, pay.status, pay.amount, pay.discount_amount), ("free", "paid", 0, Decimal("100.00")))
        self.assertTrue(Purchase.objects.filter(user=self.alice, book=self.book100).exists())
        self.assertEqual(PromoRedemption.objects.count(), 1)
        self.assertEqual(len(mail.outbox), 0)  # alice has no email address
        # and no earnings / revenue for a free grant
        self.assertEqual(EarningEntry.objects.count(), 0)

    def test_hundred_percent_off_sends_a_receipt_showing_the_discount(self):
        self.code("FREE100", percent_off=100)
        self.alice.email = "alice@example.com"
        self.alice.save()
        EmailVerification.objects.create(user=self.alice, email="alice@example.com")
        self.auth(self.alice)
        self.checkout(self.book100, "FREE100")
        self.assertEqual(len(mail.outbox), 1)
        body = mail.outbox[0].body
        self.assertIn("FREE100", body)
        self.assertIn("100.00", body)

    def test_receipt_shows_original_discount_and_paid_amount(self):
        self.code()
        self.alice.email = "alice@example.com"
        self.alice.save()
        EmailVerification.objects.create(user=self.alice, email="alice@example.com")
        self.auth(self.alice)
        self.verify(self.checkout(self.book100, "SAVE20"))
        body = mail.outbox[0].body
        self.assertIn("SAVE20", body)
        self.assertIn("INR 100.00", body)
        self.assertIn("-INR 20.00", body)
        self.assertIn("INR 80.00", body)

    def test_unavailable_payments_still_refuse_a_partial_discount(self):
        # dev checkout off and no keys: a discounted (non-zero) order must stay refused
        self.code()
        self.auth(self.alice)
        with override_settings(PAYMENTS_DEV_CHECKOUT=False):
            r = self.checkout(self.book100, "SAVE20")
        self.assertEqual(r.status_code, 503)
        self.assertEqual(Payment.objects.count(), 0)

    def test_collection_checkout_with_a_promo(self):
        col = Collection.objects.create(title="Bundle", price="200.00")
        CollectionItem.objects.create(collection=col, book=self.book100)
        self.code(percent_off=50)
        self.auth(self.alice)
        co = self.client.post(
            "/api/payments/checkout/",
            {"item_type": "collection", "collection_slug": col.slug, "promo_code": "SAVE20"},
            format="json",
        )
        self.assertEqual((co.status_code, co.data["amount_display"]), (201, "100.00"))
        self.verify(co)
        self.assertEqual(CollectionPurchase.objects.get(user=self.alice).price_paid, Decimal("100.00"))
        self.assertEqual(PromoRedemption.objects.count(), 1)


@override_settings(**RZP_KEYS)
class PromoLiveGatewayTests(PromoBase):
    def setUp(self):
        super().setUp()
        self.pub = Publisher.objects.create(user=self.bob, display_name="Pub Co", status="approved")
        self.pbook = self.make_book("Pub Book", price="100.00", publisher=self.pub)

    def start(self, user, book, code):
        with patch.object(payments, "_post", return_value={"id": f"order_live_{Payment.objects.count()}"}) as post:
            pay = commerce.start_book_checkout(user, book, promo_code=code)
        return pay, post

    def test_gateway_order_is_created_for_the_discounted_amount(self):
        self.code(percent_off=30)
        pay, post = self.start(self.alice, self.book100, "SAVE20")
        self.assertEqual(post.call_args.args[1]["amount"], 7000)  # paise
        self.assertEqual(pay.amount, Decimal("70.00"))

    def test_webhook_checks_the_discounted_amount(self):
        self.code(percent_off=30)
        pay, _ = self.start(self.alice, self.book100, "SAVE20")

        def hook(amount):
            body = json.dumps(
                {"event": "payment.captured", "payload": {"payment": {"entity": {
                    "id": "pay_w", "order_id": pay.gateway_order_id, "amount": amount, "currency": "INR"}}}}
            ).encode()
            sig = hmac.new(RZP_KEYS["RAZORPAY_WEBHOOK_SECRET"].encode(), body, hashlib.sha256).hexdigest()
            return self.client.post(
                "/api/payments/webhook/razorpay/", body, content_type="application/json",
                HTTP_X_RAZORPAY_SIGNATURE=sig,
            )

        hook(10000)  # the undiscounted price must NOT complete a discounted order
        pay.refresh_from_db()
        self.assertEqual(pay.status, "failed")
        pay2, _ = self.start(self.alice, self.book100, "SAVE20")
        pay.refresh_from_db()
        body_amount = 7000
        pay = pay2
        hook(body_amount)
        pay.refresh_from_db()
        self.assertEqual(pay.status, "paid")
        self.assertEqual(PromoRedemption.objects.count(), 1)

    def test_publisher_earnings_use_the_amount_actually_paid_and_refund_reverses(self):
        self.code(percent_off=50)
        pay, _ = self.start(self.alice, self.pbook, "SAVE20")
        pay = commerce.complete_payment(
            pay, gateway_payment_id="pay_1", signature=sign(pay.gateway_order_id, "pay_1")
        )
        sale = EarningEntry.objects.get(kind="sale")
        self.assertEqual((sale.gross, sale.commission, sale.net), (Decimal("50.00"), Decimal("10.00"), Decimal("40.00")))
        # a full refund is judged against what was PAID (50.00), not the list price
        commerce.mark_refunded(pay, refunded_paise=5000)
        pay.refresh_from_db()
        self.assertEqual(pay.status, "refunded")
        entries = EarningEntry.objects.filter(payment=pay)
        self.assertEqual(sum(e.net for e in entries), Decimal("0.00"))
        self.assertEqual(entries.filter(kind="refund").get().net, Decimal("-40.00"))
        self.assertFalse(Purchase.objects.filter(user=self.alice, book=self.pbook).exists())

    def test_partial_refund_of_a_promo_purchase_keeps_access(self):
        self.code(percent_off=50)
        pay, _ = self.start(self.alice, self.pbook, "SAVE20")
        pay = commerce.complete_payment(pay, gateway_payment_id="pay_1")
        commerce.mark_refunded(pay, refunded_paise=1000)
        pay.refresh_from_db()
        self.assertEqual(pay.status, "paid")
        self.assertEqual(EarningEntry.objects.filter(kind="refund").count(), 0)

    def test_collection_shares_sum_to_the_paid_amount(self):
        pub2 = Publisher.objects.create(user=self.staff, display_name="Other Pub", status="approved")
        a = self.make_book("A", price="30.00", publisher=self.pub)
        b = self.make_book("B", price="70.00", publisher=pub2)
        col = Collection.objects.create(title="Pair", price="100.00")
        CollectionItem.objects.create(collection=col, book=a, position=0)
        CollectionItem.objects.create(collection=col, book=b, position=1)
        self.code(percent_off=10)
        with patch.object(payments, "_post", return_value={"id": "order_col"}):
            pay = commerce.start_collection_checkout(self.alice, col, promo_code="SAVE20")
        self.assertEqual(pay.amount, Decimal("90.00"))
        pay = commerce.complete_payment(pay, gateway_payment_id="pay_c")
        grosses = {e.book_id: e.gross for e in EarningEntry.objects.filter(payment=pay)}
        self.assertEqual(grosses, {a.id: Decimal("27.00"), b.id: Decimal("63.00")})
        self.assertEqual(sum(grosses.values()), pay.amount)
        commerce.mark_refunded(pay, refunded_paise=9000)
        self.assertEqual(sum(e.net for e in EarningEntry.objects.filter(payment=pay)), Decimal("0.00"))


# ===========================================================================
# 6. Library search / sort / last opened
# ===========================================================================

class LibraryFeatureTests(FeatureBase):
    def setUp(self):
        super().setUp()
        other_author = self.author.__class__.objects.create(name="Zed Writer")
        self.b1 = self.make_book("Alpha Guide")
        self.b2 = self.make_book("Beta Notes", author=other_author)
        self.b3 = self.make_book("Gamma Audio")
        self.b2.pdf_file.save("b.pdf", ContentFile(pdf_bytes(3)), save=True)
        self.b3.audio_file.save("g.mp3", ContentFile(b"ID3" + b"\0" * 50), save=True)
        base = timezone.now() - timedelta(days=10)
        for i, b in enumerate((self.b1, self.b2, self.b3)):
            p = Purchase.objects.create(user=self.alice, book=b, price_paid="5.00")
            Purchase.objects.filter(pk=p.pk).update(purchased_at=base + timedelta(days=i))
        self.auth(self.alice)

    def get(self, query=""):
        r = self.client.get(f"/api/library/?{query}")
        self.assertEqual(r.status_code, 200, r.data)
        return r

    def titles(self, query=""):
        return [e["book"]["title"] for e in self.get(query).data["results"]]

    def test_default_order_unchanged_and_shape(self):
        r = self.get()
        self.assertEqual(set(r.data), {"count", "next", "previous", "results"})
        self.assertEqual(self.titles(), ["Gamma Audio", "Beta Notes", "Alpha Guide"])
        self.assertEqual(self.titles("ordering=added"), self.titles())
        self.assertIn("last_opened_at", r.data["results"][0])

    def test_search_by_title_or_author(self):
        self.assertEqual(self.titles("q=beta"), ["Beta Notes"])
        self.assertEqual(self.titles("q=zed"), ["Beta Notes"])
        self.assertEqual(self.titles("q=zzz"), [])
        self.assertEqual(self.get("q=beta").data["count"], 1)

    def test_kind_filter(self):
        self.assertEqual(self.titles("kind=pdf"), ["Beta Notes"])
        self.assertEqual(self.titles("kind=audio"), ["Gamma Audio"])
        self.assertEqual(self.titles("kind=video"), [])
        self.assertEqual(self.client.get("/api/library/?kind=epub").status_code, 400)

    def test_status_filter_matches_the_frontend_definition(self):
        # b1 opened at 0% (in progress), b2 at 99% (finished), b3 never opened.
        ReadingProgress.objects.create(user=self.alice, book=self.b1, percent=0)
        ReadingProgress.objects.create(user=self.alice, book=self.b2, percent=99)
        # Someone else's progress must not count for alice.
        ReadingProgress.objects.create(user=self.bob, book=self.b3, percent=100)
        self.assertEqual(self.titles("status=in_progress"), ["Alpha Guide"])
        self.assertEqual(self.titles("status=finished"), ["Beta Notes"])
        self.assertEqual(self.titles("status=not_started"), ["Gamma Audio"])
        self.assertEqual(self.get("status=finished").data["count"], 1)
        self.assertEqual(len(self.titles("status=")), 3)  # empty = no filter
        ReadingProgress.objects.filter(user=self.alice, book=self.b2).update(percent=98.5)
        self.assertEqual(self.titles("status=in_progress&ordering=title"), ["Alpha Guide", "Beta Notes"])
        self.assertEqual(self.titles("status=finished"), [])
        # Combines with the other filters.
        self.assertEqual(self.titles("status=in_progress&kind=pdf"), ["Beta Notes"])
        self.assertEqual(self.titles("status=in_progress&q=alpha"), ["Alpha Guide"])
        self.assertEqual(self.client.get("/api/library/?status=done").status_code, 400)

    def test_title_ordering(self):
        self.assertEqual(self.titles("ordering=title"), ["Alpha Guide", "Beta Notes", "Gamma Audio"])
        self.assertEqual(self.client.get("/api/library/?ordering=weird").status_code, 400)

    def test_recent_orders_by_last_opened_nulls_last_then_purchase_date(self):
        self.assertEqual(self.titles("ordering=recent"), ["Gamma Audio", "Beta Notes", "Alpha Guide"])
        for book, days_ago in ((self.b1, 1), (self.b2, 3)):
            p = ReadingProgress.objects.create(user=self.alice, book=book, percent=10)
            ReadingProgress.objects.filter(pk=p.pk).update(updated_at=timezone.now() - timedelta(days=days_ago))
        entries = self.get("ordering=recent").data["results"]
        self.assertEqual([e["book"]["title"] for e in entries], ["Alpha Guide", "Beta Notes", "Gamma Audio"])
        self.assertIsNotNone(entries[0]["last_opened_at"])
        self.assertIsNone(entries[2]["last_opened_at"])

    def test_filters_combine_and_paginate(self):
        self.assertEqual(self.titles("q=a&ordering=title&page_size=2"), ["Alpha Guide", "Beta Notes"])

    def test_query_count_constant_with_search_and_sort(self):
        query = "q=book&ordering=recent&kind=pdf"
        def add(n):
            for i in range(n):
                b = self.make_book(f"Book {n}-{i}")
                b.pdf_file.save("x.pdf", ContentFile(pdf_bytes(2)), save=True)
                Purchase.objects.create(user=self.alice, book=b, price_paid="1.00")
                ReadingProgress.objects.create(user=self.alice, book=b, percent=5)
        add(2)
        with CaptureQueriesContext(connection) as small:
            self.get(query)
        add(8)
        with CaptureQueriesContext(connection) as large:
            self.get(query)
        self.assertEqual(len(small), len(large))


# ===========================================================================
# 7. Certificates
# ===========================================================================

class CertificateTests(FeatureBase):
    def setUp(self):
        super().setUp()
        self.quiz, self.qs = make_quiz(self.book)
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.submit = f"/api/books/{self.book.id}/quiz/submit/"
        self.auth(self.alice)

    def answers(self, *picks):
        return {str(q.id): (right if pick else wrong).id for (q, right, wrong), pick in zip(self.qs, picks)}

    def test_failing_creates_nothing_and_passing_creates_once(self):
        bad = self.client.post(self.submit, {"answers": self.answers(True, False)}, format="json")
        self.assertIsNone(bad.data["certificate_code"])
        self.assertEqual(self.client.get(f"/api/books/{self.book.id}/certificate/").status_code, 404)
        good = self.client.post(self.submit, {"answers": self.answers(True, True)}, format="json")
        code = good.data["certificate_code"]
        self.assertTrue(code)
        self.assertGreaterEqual(len(code), 8)
        self.assertRegex(code, r"^[A-Za-z0-9_-]+$")
        again = self.client.post(self.submit, {"answers": self.answers(True, True)}, format="json")
        self.assertEqual(again.data["certificate_code"], code)
        worse = self.client.post(self.submit, {"answers": self.answers(False, False)}, format="json")
        self.assertEqual(worse.data["certificate_code"], code)  # keeps the one already earned
        self.assertEqual(Certificate.objects.count(), 1)
        cert = Certificate.objects.get()
        self.assertEqual((cert.user, cert.book, cert.score), (self.alice, self.book, 100))
        self.assertEqual(cert.attempt.passed, True)

    def test_owner_endpoint(self):
        self.alice.first_name, self.alice.last_name = "Alice", "Smith"
        self.alice.save()
        self.client.post(self.submit, {"answers": self.answers(True, True)}, format="json")
        r = self.client.get(f"/api/books/{self.book.id}/certificate/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(
            set(r.data),
            {"code", "holder_name", "book_title", "author", "score", "issued_at", "verify_url_path"},
        )
        self.assertEqual(r.data["holder_name"], "Alice Smith")
        self.assertEqual((r.data["book_title"], r.data["author"]), ("Owned Title", "Test Author"))
        self.assertEqual(r.data["verify_url_path"], f"/certificates/{r.data['code']}")
        # someone else has none for this book, and anonymous can't ask
        self.auth(self.bob)
        self.assertEqual(self.client.get(f"/api/books/{self.book.id}/certificate/").status_code, 404)
        self.logout()
        self.assertEqual(self.client.get(f"/api/books/{self.book.id}/certificate/").status_code, 401)

    def test_public_verification_hides_private_details(self):
        self.alice.first_name, self.alice.last_name, self.alice.email = "Alice", "Smith", "a@x.com"
        self.alice.save()
        code = self.client.post(self.submit, {"answers": self.answers(True, True)}, format="json").data[
            "certificate_code"
        ]
        self.logout()
        r = self.client.get(f"/api/certificates/{code}/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["holder_name"], "Alice S.")
        self.assertEqual(r.data["book_title"], "Owned Title")
        self.assertNotIn("a@x.com", json.dumps(r.data, default=str))
        self.assertNotIn("Smith", json.dumps(r.data, default=str))
        self.assertEqual(self.client.get("/api/certificates/nope/").status_code, 404)

    def test_username_is_used_when_there_is_no_name(self):
        code = self.client.post(self.submit, {"answers": self.answers(True, True)}, format="json").data[
            "certificate_code"
        ]
        self.assertEqual(self.client.get(f"/api/certificates/{code}/").data["holder_name"], "alice")

    def test_unique_per_user_and_book(self):
        self.client.post(self.submit, {"answers": self.answers(True, True)}, format="json")
        with self.assertRaises(IntegrityError), transaction.atomic():
            Certificate.objects.create(code="dupe", user=self.alice, book=self.book, score=100)


# ===========================================================================
# 8. Streaks
# ===========================================================================

class StreakTests(FeatureBase):
    def mark(self, *days_ago):
        today = activity.today()
        for d in days_ago:
            activity.record(self.alice, day=today - timedelta(days=d))

    def test_progress_save_records_one_row_a_day(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)
        for page in (1, 2, 3):
            self.client.put(f"/api/books/{self.book.id}/progress/", {"last_page": page}, format="json")
        row = ReadingActivity.objects.get(user=self.alice)
        self.assertEqual((row.date, row.events), (activity.today(), 3))
        r = self.client.get("/api/me/streak/")
        self.assertEqual(r.data["today_active"], True)
        self.assertEqual(r.data["current_streak"], 1)

    def test_requires_login(self):
        self.assertEqual(self.client.get("/api/me/streak/").status_code, 401)

    def test_numbers(self):
        self.mark(0, 1, 2, 3, 10, 11, 12, 13, 14, 15)
        self.auth(self.alice)
        r = self.client.get("/api/me/streak/").data
        self.assertEqual(
            set(r),
            {
                "current_streak", "longest_streak", "active_days_last_30", "today_active", "last_7",
                "today_seconds", "daily_goal_minutes",
            },
        )
        self.assertEqual((r["current_streak"], r["longest_streak"]), (4, 6))
        self.assertEqual(r["active_days_last_30"], 10)
        self.assertTrue(r["today_active"])
        self.assertEqual(r["last_7"], [False, False, False, True, True, True, True])  # oldest -> today

    def test_streak_survives_until_a_full_day_is_missed(self):
        self.mark(1, 2, 3)  # nothing yet today
        stats = activity.streak_stats(self.alice)
        self.assertEqual((stats["current_streak"], stats["today_active"]), (3, False))
        ReadingActivity.objects.all().delete()
        self.mark(2, 3)  # missed yesterday
        self.assertEqual(activity.streak_stats(self.alice)["current_streak"], 0)
        self.assertEqual(activity.streak_stats(self.alice)["longest_streak"], 2)

    def test_empty(self):
        stats = activity.streak_stats(self.alice)
        self.assertEqual(stats["last_7"], [False] * 7)
        self.assertEqual((stats["current_streak"], stats["longest_streak"]), (0, 0))

    @override_settings(ACTIVITY_TIMEZONE="Asia/Kolkata")
    def test_day_follows_the_configured_timezone(self):
        late = timezone.now().replace(hour=20, minute=0)  # 20:00 UTC = 01:30 next day in India
        with patch("store.activity.timezone.now", return_value=late):
            self.assertEqual(activity.today(), (late + timedelta(hours=5, minutes=30)).date())

    def test_recording_never_breaks_saving_progress(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)
        with patch.object(ReadingActivity.objects, "filter", side_effect=RuntimeError("boom")):
            r = self.client.put(f"/api/books/{self.book.id}/progress/", {"last_page": 2}, format="json")
        self.assertEqual(r.status_code, 200)


# ===========================================================================
# 9. Events / analytics
# ===========================================================================

class EventTests(FeatureBase):
    def post(self, body, **kw):
        return self.client.post("/api/events/", body, format="json", **kw)

    def test_anonymous_event_is_stored_and_returns_204(self):
        r = self.post({"name": "view_book", "session": "s1", "path": "/books/1", "props": {"book_id": 1}})
        self.assertEqual(r.status_code, 204)
        ev = AnalyticsEvent.objects.get()
        self.assertEqual((ev.name, ev.session, ev.path, ev.props, ev.user), ("view_book", "s1", "/books/1", {"book_id": 1}, None))

    def test_signed_in_event_records_the_user(self):
        self.auth(self.alice)
        self.post({"name": "search", "props": {"q": "python"}})
        self.assertEqual(AnalyticsEvent.objects.get().user, self.alice)

    def test_unknown_names_and_junk_bodies_are_ignored_with_204(self):
        for body in ({"name": "hack"}, {"name": 5}, {}, ["x"], "str", {"name": "view_book", "props": "nope"}):
            r = self.post(body)
            self.assertEqual(r.status_code, 204, body)
        self.assertEqual(AnalyticsEvent.objects.filter(name="view_book").count(), 1)  # the one with bad props
        self.assertEqual(AnalyticsEvent.objects.exclude(name="view_book").count(), 0)
        self.assertEqual(
            self.client.post("/api/events/", "not json{", content_type="application/json").status_code, 204
        )

    def test_every_allowlisted_name_is_accepted(self):
        for name in analytics.ALLOWED_EVENTS:
            self.post({"name": name})
        self.assertEqual(AnalyticsEvent.objects.count(), len(analytics.ALLOWED_EVENTS))

    def test_props_are_capped_and_cleaned(self):
        props = {f"k{i}": "x" * 500 for i in range(40)}
        props.update({"email": "a@b.c", "nested": {"a": 1}, "list": [1], "ok": 7, "flag": True})
        self.post({"name": "search", "props": props})
        stored = AnalyticsEvent.objects.get().props
        self.assertLessEqual(len(json.dumps(stored).encode()), analytics.MAX_PROPS_BYTES)
        self.assertNotIn("email", stored)
        self.assertNotIn("nested", stored)
        self.assertTrue(all(len(v) <= 200 for v in stored.values() if isinstance(v, str)))

    def test_client_error_message_truncated_to_300(self):
        self.post({"name": "client_error", "props": {"message": "e" * 1000}})
        self.assertEqual(len(AnalyticsEvent.objects.get().props["message"]), 300)

    def test_path_and_session_are_bounded(self):
        self.post({"name": "search", "path": "/" + "p" * 900, "session": "s" * 200})
        ev = AnalyticsEvent.objects.get()
        self.assertEqual((len(ev.path), len(ev.session)), (300, 64))

    def test_throttled(self):
        with patch.dict("rest_framework.throttling.ScopedRateThrottle.THROTTLE_RATES", {"events": "3/min"}):
            codes = [self.post({"name": "search"}).status_code for _ in range(5)]
        self.assertEqual(codes, [204, 204, 204, 429, 429])

    def test_prune_command(self):
        from django.core.management import call_command

        old = AnalyticsEvent.objects.create(name="search")
        AnalyticsEvent.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=100))
        AnalyticsEvent.objects.create(name="search")
        out = io.StringIO()
        call_command("prune_events", "--days", "90", stdout=out)
        self.assertEqual(AnalyticsEvent.objects.count(), 1)
        self.assertIn("Deleted 1", out.getvalue())


class FunnelTests(FeatureBase):
    def ev(self, name, session=None, user=None, days_ago=0, **props):
        e = AnalyticsEvent.objects.create(name=name, session=session, user=user, props=props)
        if days_ago:
            AnalyticsEvent.objects.filter(pk=e.pk).update(created_at=timezone.now() - timedelta(days=days_ago))

    def test_admin_only(self):
        self.assertEqual(self.client.get("/api/admin/analytics/funnel/").status_code, 401)
        self.auth(self.alice)
        self.assertEqual(self.client.get("/api/admin/analytics/funnel/").status_code, 403)

    def test_funnel_counts_and_rates(self):
        for s in ("a", "b", "c", "d"):
            self.ev("view_book", s, book_id=self.book.id)
        self.ev("view_book", "a", book_id=self.book.id)  # repeat view, same visitor
        self.ev("view_book", None, self.alice, book_id=self.video_book.id)
        for s in ("a", "b"):
            self.ev("begin_checkout", s)
        self.ev("purchase", "a")
        self.ev("client_error", "z", message="boom")
        self.ev("view_book", "old", days_ago=60, book_id=self.book.id)  # outside the window
        self.auth(self.staff)
        r = self.client.get("/api/admin/analytics/funnel/?days=30")
        self.assertEqual(r.status_code, 200, r.data)
        rows = {e["name"]: e for e in r.data["events"]}
        self.assertEqual(rows["view_book"]["count"], 6)
        self.assertEqual(rows["view_book"]["unique_users"], 1)
        self.assertEqual(rows["view_book"]["unique_visitors"], 5)
        self.assertEqual(rows["search"]["count"], 0)
        steps = {s["name"]: s for s in r.data["funnel"]}
        self.assertEqual([s["visitors"] for s in r.data["funnel"]], [5, 2, 1])
        self.assertEqual(steps["begin_checkout"]["rate_from_previous"], 0.4)
        self.assertEqual(steps["purchase"]["rate_from_previous"], 0.5)
        self.assertEqual(steps["purchase"]["rate_from_first"], 0.2)
        self.assertEqual(r.data["client_errors"], 1)
        top = r.data["top_viewed_books"]
        self.assertEqual((top[0]["book_id"], top[0]["title"], top[0]["views"]), (self.book.id, "Owned Title", 5))
        self.assertEqual(top[1]["book_id"], self.video_book.id)
        wide = self.client.get("/api/admin/analytics/funnel/?days=90").data
        self.assertEqual({e["name"]: e["count"] for e in wide["events"]}["view_book"], 7)
        self.assertEqual(self.client.get("/api/admin/analytics/funnel/?days=x").status_code, 400)

    def test_preview_funnel_compares_peekers_with_the_rest(self):
        for s in ("a", "b", "c", "d"):
            self.ev("view_book", s, book_id=self.book.id)
        for s in ("a", "b"):
            self.ev("sample_open", s)
        self.ev("sample_end", "a")
        self.ev("sample_cta", "a")
        self.ev("purchase", "a")
        self.ev("purchase", "c")
        self.auth(self.staff)
        preview = self.client.get("/api/admin/analytics/funnel/").data["preview"]
        self.assertEqual([s["visitors"] for s in preview["steps"]], [2, 1, 1, 1])
        self.assertEqual(preview["buy_rate"]["peeked"], {"viewers": 2, "buyers": 1, "rate": 0.5})
        self.assertEqual(preview["buy_rate"]["not_peeked"], {"viewers": 2, "buyers": 1, "rate": 0.5})

    def test_preview_events_are_stored(self):
        for name in ("sample_end", "sample_cta"):
            self.client.post("/api/events/", {"name": name, "session": "s1"}, format="json")
        self.assertEqual(AnalyticsEvent.objects.filter(session="s1").count(), 2)

    def test_query_count_does_not_grow_with_events(self):
        self.auth(self.staff)
        self.ev("view_book", "a", book_id=self.book.id)
        with CaptureQueriesContext(connection) as small:
            self.client.get("/api/admin/analytics/funnel/")
        for i in range(30):
            self.ev("view_book", f"s{i}", book_id=self.book.id)
        with CaptureQueriesContext(connection) as large:
            self.client.get("/api/admin/analytics/funnel/")
        self.assertEqual(len(small), len(large))


# ===========================================================================
# 11. Google sign-in
# ===========================================================================

GOOGLE_ID = "123-abc.apps.googleusercontent.com"


def claims(**over):
    base = {
        "aud": GOOGLE_ID, "iss": "https://accounts.google.com", "email": "newbie@gmail.com",
        "email_verified": "true", "sub": "1234", "given_name": "New", "family_name": "Bie",
        "exp": str(int(timezone.now().timestamp()) + 600),
    }
    base.update(over)
    return base


@override_settings(GOOGLE_CLIENT_ID=GOOGLE_ID)
class GoogleSignInTests(FeatureBase):
    def login(self, tokeninfo):
        with patch.object(google_auth, "fetch_tokeninfo", return_value=tokeninfo):
            return self.client.post("/api/auth/google/", {"credential": "tok"}, format="json")

    def test_config_exposes_the_client_id(self):
        self.assertEqual(self.client.get("/api/auth/config/").data, {"google_client_id": GOOGLE_ID})
        with override_settings(GOOGLE_CLIENT_ID=""):
            self.assertEqual(self.client.get("/api/auth/config/").data, {"google_client_id": None})

    def test_new_user_is_created_verified_with_an_unusable_password(self):
        r = self.login(claims())
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(set(r.data), {"token", "user"})
        user = User.objects.get(email="newbie@gmail.com")
        self.assertEqual(r.data["user"]["id"], user.id)
        self.assertTrue(r.data["user"]["email_verified"])
        self.assertFalse(user.has_usable_password())
        self.assertEqual(user.username, "newbie")
        self.assertEqual(Token.objects.get(user=user).key, r.data["token"])
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {r.data['token']}")
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 200)

    def test_same_shape_as_password_login(self):
        google = self.login(claims())
        user = User.objects.get(email="newbie@gmail.com")
        user.set_password("Str0ngPass!42")
        user.save()
        normal = self.client.post("/api/auth/login/", {"username": user.username, "password": "Str0ngPass!42"}, format="json")
        self.assertEqual(set(google.data), set(normal.data))
        self.assertEqual(set(google.data["user"]), set(normal.data["user"]))

    def test_username_collision_gets_a_suffix(self):
        User.objects.create_user("newbie", password="x" * 12)
        self.login(claims())
        self.assertEqual(User.objects.get(email="newbie@gmail.com").username, "newbie2")

    def test_existing_account_is_linked_by_email(self):
        existing = User.objects.create_user("carol", email="Carol@Gmail.com", password="carolpass123!")
        EmailVerification.objects.create(user=existing, email="Carol@Gmail.com")
        r = self.login(claims(email="carol@gmail.com"))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["user"]["id"], existing.id)
        existing.refresh_from_db()
        self.assertTrue(existing.check_password("carolpass123!"))  # a verified account keeps its password

    def test_linking_an_unverified_squatter_account_locks_out_their_password(self):
        squatter = User.objects.create_user("squat", email="victim@gmail.com", password="squatpass123!")
        r = self.login(claims(email="victim@gmail.com"))
        self.assertEqual(r.status_code, 200)
        squatter.refresh_from_db()
        self.assertFalse(squatter.has_usable_password())
        self.assertTrue(r.data["user"]["email_verified"])

    def test_staff_account_keeps_its_password_when_linked(self):
        self.staff.email = "boss@gmail.com"
        self.staff.save()
        self.login(claims(email="boss@gmail.com"))
        self.staff.refresh_from_db()
        self.assertTrue(self.staff.check_password("adminpass123!"))

    def test_inactive_account_is_refused(self):
        User.objects.create_user("gone", email="gone@gmail.com", password="x" * 12, is_active=False)
        self.assertEqual(self.login(claims(email="gone@gmail.com")).status_code, 403)

    def test_rejections(self):
        for bad in (
            claims(aud="someone-elses-client"),
            claims(email_verified="false"),
            claims(email_verified=False),
            claims(iss="https://evil.example"),
            claims(exp="1"),
            claims(email=""),
            None,  # Google said no
        ):
            r = self.login(bad)
            self.assertEqual(r.status_code, 400, bad)
        self.assertFalse(User.objects.filter(email="newbie@gmail.com").exists())
        self.assertEqual(self.client.post("/api/auth/google/", {}, format="json").status_code, 400)

    def test_accepts_bare_google_issuer_and_boolean_true(self):
        self.assertEqual(self.login(claims(iss="accounts.google.com", email_verified=True)).status_code, 200)

    def test_disabled_without_a_client_id(self):
        with override_settings(GOOGLE_CLIENT_ID=""):
            r = self.login(claims())
        self.assertEqual(r.status_code, 404)

    def test_token_is_never_logged(self):
        with self.assertLogs("store.auth", level="INFO") as logs:
            self.login(claims())
        self.assertTrue(logs.output)
        self.assertNotIn("credential", " ".join(logs.output))
        self.assertNotIn("tok ", " ".join(logs.output) + " ")

    def test_uses_the_auth_throttle(self):
        from rest_framework.settings import api_settings

        with patch.dict(api_settings.DEFAULT_THROTTLE_RATES, {"auth": "2/min"}):
            codes = [self.login(None).status_code for _ in range(4)]
        self.assertEqual(codes, [400, 400, 429, 429])

    def test_verify_calls_tokeninfo_over_https_with_a_timeout(self):
        captured = {}

        class Resp:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                return json.dumps(claims()).encode()

        def fake_urlopen(req, timeout=None):
            captured.update(url=req.full_url, timeout=timeout)
            return Resp()

        with patch.object(google_auth, "urlopen", fake_urlopen):
            out = google_auth.verify_credential("abc.def.ghi")
        self.assertEqual(out["email"], "newbie@gmail.com")
        self.assertTrue(captured["url"].startswith("https://oauth2.googleapis.com/tokeninfo?id_token="))
        self.assertEqual(captured["timeout"], 5)


# ===========================================================================
# 12. Sitemap data
# ===========================================================================

class SitemapTests(FeatureBase):
    def test_shape_filtering_and_caching(self):
        pub = Publisher.objects.create(user=self.bob, display_name="Pub Co", status="approved")
        hidden_pub = Publisher.objects.create(user=self.alice, display_name="Hidden", status="pending")
        self.make_book("Pub Book", publisher=pub)
        self.make_book("Hidden Pub Book", publisher=hidden_pub, is_published=False)
        Collection.objects.create(title="Live", is_published=True)
        Collection.objects.create(title="Draft", is_published=False)
        r = self.client.get("/api/sitemap-data/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(set(r.data), {"books", "collections", "publishers"})
        ids = {b["id"] for b in r.data["books"]}
        self.assertIn(self.book.id, ids)
        self.assertNotIn(self.draft.id, ids)
        self.assertEqual(set(r.data["books"][0]), {"id", "updated_at"})
        self.assertEqual([c["slug"] for c in r.data["collections"]], ["live"])
        self.assertEqual(r.data["publishers"], [{"slug": "pub-co"}])
        self.assertEqual(r["Cache-Control"], "public, max-age=300, stale-while-revalidate=600")

    def test_few_queries_and_a_cap(self):
        for i in range(12):
            self.make_book(f"M{i}")
            Collection.objects.create(title=f"Col {i}")
        with CaptureQueriesContext(connection) as ctx:
            self.client.get("/api/sitemap-data/")
        self.assertLessEqual(len(ctx), 4)
        from . import feature_views

        with patch.object(feature_views, "SITEMAP_MAX_BOOKS", 5):
            self.assertEqual(len(self.client.get("/api/sitemap-data/").data["books"]), 5)
