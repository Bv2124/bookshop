"""Speed-related behaviour: pagination, compression, caching headers, thumbnails."""
import gzip
import importlib
import io
from datetime import date

from django.core.files.base import ContentFile
from django.db import connection
from django.test.utils import CaptureQueriesContext
from PIL import Image
from rest_framework import status

from .models import Book, Payment, Purchase, Review
from .tests import BaseAPITest


def png_bytes(size=(1200, 1600), color=(120, 40, 160)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, "PNG")
    return buf.getvalue()


class PaginationTests(BaseAPITest):
    def test_library_is_paginated_and_only_serializes_the_page(self):
        for i in range(25):
            b = Book.objects.create(
                title=f"Bulk {i:02d}", price="1.00", published=date(2024, 1, 1),
                author=self.author, is_published=True,
            )
            Purchase.objects.create(user=self.alice, book=b, price_paid="1.00")
        self.auth(self.alice)
        first = self.client.get("/api/library/")
        self.assertEqual(first.data["count"], 25)
        self.assertEqual(len(first.data["results"]), 20)
        self.assertIsNotNone(first.data["next"])
        second = self.client.get("/api/library/?page=2")
        self.assertEqual(len(second.data["results"]), 5)
        small = self.client.get("/api/library/?page_size=3")
        self.assertEqual(len(small.data["results"]), 3)
        capped = self.client.get("/api/library/?page_size=500")
        self.assertEqual(len(capped.data["results"]), 25)  # max 50 per page

    def test_library_query_count_does_not_grow_with_page_size(self):
        self.auth(self.alice)
        counts = []
        for n in (3, 12):
            for i in range(n):
                b = Book.objects.create(
                    title=f"Q{n}-{i}", price="1.00", published=date(2024, 1, 1),
                    author=self.author, is_published=True,
                )
                Purchase.objects.create(user=self.alice, book=b, price_paid="1.00")
            with CaptureQueriesContext(connection) as ctx:
                self.client.get("/api/library/")
            counts.append(len(ctx))
        self.assertEqual(counts[0], counts[1], counts)

    def test_order_history_is_paginated(self):
        for i in range(22):
            Payment.objects.create(
                user=self.alice, kind=Payment.Kind.BOOK, book=self.book, amount="9.99",
                gateway=Payment.Gateway.RAZORPAY, gateway_order_id=f"order_{i}",
                status=Payment.Status.PAID,
            )
        self.auth(self.alice)
        r = self.client.get("/api/payments/")
        self.assertEqual((r.data["count"], len(r.data["results"])), (22, 20))

    def test_reviews_paginate_and_mine_finds_my_review_on_any_page(self):
        users = [self.alice, self.bob, self.staff]
        from django.contrib.auth import get_user_model

        User = get_user_model()
        for i in range(12):
            users.append(User.objects.create_user(f"reader{i}", password="x" * 12))
        for u in users:
            Purchase.objects.get_or_create(user=u, book=self.book, defaults={"price_paid": "9.99"})
            Review.objects.create(user=u, book=self.book, rating=4, comment=u.username)
        self.auth(self.alice)
        page1 = self.client.get(f"/api/reviews/?book={self.book.id}")
        self.assertEqual(page1.data["count"], 15)
        self.assertEqual(len(page1.data["results"]), 10)
        mine = self.client.get(f"/api/reviews/?book={self.book.id}&mine=1")
        self.assertEqual([r["comment"] for r in mine.data["results"]], ["alice"])
        self.logout()  # anonymous mine=1 is ignored, not an error
        self.assertEqual(self.client.get(f"/api/reviews/?book={self.book.id}&mine=1").data["count"], 15)


class TransportTests(BaseAPITest):
    def test_json_is_gzipped_when_the_client_accepts_it(self):
        for i in range(30):
            Book.objects.create(
                title=f"Filler title number {i}", price="1.00", published=date(2024, 1, 1),
                author=self.author, is_published=True, description="x " * 100,
            )
        plain = self.client.get("/api/books/")
        zipped = self.client.get("/api/books/", HTTP_ACCEPT_ENCODING="gzip")
        self.assertEqual(zipped["Content-Encoding"], "gzip")
        body = gzip.decompress(zipped.content)
        self.assertEqual(body, plain.content)
        self.assertLess(len(zipped.content), len(plain.content) // 2)

    def test_media_streams_are_never_compressed(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)
        r = self.client.get(f"/api/books/{self.book.id}/file/", HTTP_ACCEPT_ENCODING="gzip")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.has_header("Content-Encoding"))
        part = self.client.get(
            f"/api/books/{self.book.id}/file/", HTTP_ACCEPT_ENCODING="gzip", HTTP_RANGE="bytes=0-9"
        )
        self.assertEqual(part.status_code, 206)

    def test_anonymous_catalogue_reads_are_briefly_cacheable(self):
        for path in ("/api/books/", f"/api/books/{self.book.id}/", "/api/collections/", "/api/publishers/"):
            r = self.client.get(path)
            self.assertIn("public", r["Cache-Control"], path)
            self.assertIn("stale-while-revalidate", r["Cache-Control"], path)
            self.assertIn("Authorization", r["Vary"], path)

    def test_signed_in_reads_are_private_and_revalidated(self):
        self.auth(self.alice)
        r = self.client.get("/api/books/")
        self.assertEqual(r["Cache-Control"], "private, no-cache")
        self.assertTrue(r.has_header("ETag"))
        again = self.client.get("/api/books/", HTTP_IF_NONE_MATCH=r["ETag"])
        self.assertEqual(again.status_code, status.HTTP_304_NOT_MODIFIED)
        self.assertEqual(again.content, b"")

    def test_credentials_and_money_endpoints_are_never_stored(self):
        self.auth(self.alice)
        for path in ("/api/auth/me/", "/api/payments/", "/api/payments/config/"):
            self.assertEqual(self.client.get(path)["Cache-Control"], "no-store", path)

    def test_user_specific_subresources_are_not_public_even_anonymously(self):
        # A quiz/progress GET without credentials is a 401/403, which isn't cached
        # at all (only 200s get headers).
        r = self.client.get(f"/api/books/{self.book.id}/quiz/")
        self.assertNotIn("public", r.get("Cache-Control", ""))


class CoverThumbTests(BaseAPITest):
    def make(self, title="Thumbed"):
        book = Book(title=title, price="1.00", published=date(2024, 1, 1), author=self.author, is_published=True)
        book.cover_image.save("c.png", ContentFile(png_bytes()), save=False)
        book.save()
        return book

    def test_saving_a_cover_builds_a_much_smaller_webp(self):
        book = self.make()
        self.assertTrue(book.cover_thumb)
        thumb = Image.open(book.cover_thumb.path)
        self.assertEqual(thumb.format, "WEBP")
        self.assertLessEqual(thumb.width, 400)
        self.assertLess(book.cover_thumb.size, book.cover_image.size / 3)

    def test_api_exposes_the_thumb_and_replacing_the_cover_refreshes_it(self):
        book = self.make()
        r = self.client.get("/api/books/")
        row = next(b for b in r.data["results"] if b["id"] == book.id)
        self.assertTrue(row["cover_thumb"])
        old = book.cover_thumb.name
        book.cover_image.save("c2.png", ContentFile(png_bytes(color=(10, 200, 90))), save=False)
        book.save()
        book.refresh_from_db()
        self.assertTrue(book.cover_thumb)
        self.assertNotEqual(Image.open(book.cover_thumb.path).getpixel((5, 5)), (120, 40, 160))
        self.assertIsNotNone(old)

    def test_broken_cover_never_blocks_saving(self):
        book = Book(title="Broken", price="1.00", published=date(2024, 1, 1), author=self.author)
        book.cover_image.save("bad.png", ContentFile(b"not an image"), save=False)
        book.save()  # must not raise
        book.refresh_from_db()
        self.assertTrue(book.pk)
        self.assertFalse(book.cover_thumb)

    def test_books_without_a_cover_are_untouched(self):
        self.assertFalse(Book.objects.get(pk=self.book.pk).cover_thumb)


class SearchIndexMigrationTests(BaseAPITest):
    def test_trigram_migration_is_a_noop_off_postgres(self):
        mod = importlib.import_module("store.migrations.0013_search_trigram_indexes")
        from types import SimpleNamespace

        executed = []
        editor = SimpleNamespace(
            connection=SimpleNamespace(vendor=connection.vendor, alias="default"),
            execute=executed.append,
        )
        mod.add_trigram_indexes(None, editor)
        mod.drop_trigram_indexes(None, editor)
        self.assertEqual(connection.vendor, "sqlite")
        self.assertEqual(executed, [])  # nothing is issued off PostgreSQL

    def test_on_postgres_it_creates_the_extension_then_three_gin_indexes(self):
        mod = importlib.import_module("store.migrations.0013_search_trigram_indexes")
        from types import SimpleNamespace
        from unittest import mock

        executed = []
        editor = SimpleNamespace(
            connection=SimpleNamespace(vendor="postgresql", alias="default"),
            execute=executed.append,
        )
        with mock.patch.object(mod.transaction, "atomic"):
            mod.add_trigram_indexes(None, editor)
        self.assertEqual(executed[0], "CREATE EXTENSION IF NOT EXISTS pg_trgm")
        self.assertEqual(len(executed), 4)
        self.assertTrue(all("gin_trgm_ops" in sql for sql in executed[1:]))
