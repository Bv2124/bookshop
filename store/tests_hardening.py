"""Hardening / performance batch: health probe, object-storage redirect, startup
config audit, query-count regressions, upload sniffing, video-host allow-list,
media throttles + ticket log, conditional media headers, the offline manifest and
the configurable admin path."""
import importlib
import io
import os
import time
from datetime import date, timedelta
from types import SimpleNamespace
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.storage import InMemoryStorage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import SimpleTestCase, TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.urls import clear_url_caches
from django.utils import timezone
from PIL import Image
from rest_framework import serializers, status

from . import config_checks, payments
from .models import (
    Book,
    BookLink,
    Collection,
    CollectionItem,
    CollectionPurchase,
    Payment,
    Publisher,
    Purchase,
    Quiz,
    QuizChoice,
    QuizQuestion,
    Review,
    get_protected_storage,
)
from .serializers import _validate_upload
from .tests import PDF_BYTES, BaseAPITest
from .tests_performance import png_bytes
from .tests_publishers import PublisherBase
from .throttles import MediaStreamThrottle, MediaTicketThrottle

User = get_user_model()

MP3 = b"ID3" + b"\x00" * 64
MP4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 64
WEBM = b"\x1a\x45\xdf\xa3" + b"\x00" * 64


def upload(name, data):
    return SimpleUploadedFile(name, data)


# ---------------------------------------------------------------------------
# 1. /healthz/
# ---------------------------------------------------------------------------

class HealthzTests(BaseAPITest):
    def test_ok_without_auth_or_database(self):
        with CaptureQueriesContext(connection) as ctx:
            r = self.client.get("/healthz/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json(), {"status": "ok"})
        self.assertEqual(len(ctx), 0)
        self.assertNotIn("public", r["Cache-Control"])

    def test_db_flag_runs_select_1(self):
        with CaptureQueriesContext(connection) as ctx:
            r = self.client.get("/healthz/?db=1")
        self.assertEqual(r.json(), {"status": "ok"})
        self.assertEqual([q["sql"] for q in ctx], ["SELECT 1"])

    def test_db_flag_reports_503_when_database_is_down(self):
        with mock.patch("store.health.connection") as conn:
            conn.cursor.side_effect = RuntimeError("down")
            r = self.client.get("/healthz/?db=1")
        self.assertEqual(r.status_code, 503)
        self.assertEqual(r.json()["status"], "error")

    def test_never_throttled(self):
        for _ in range(100):
            self.assertEqual(self.client.get("/healthz/").status_code, 200)

    def test_post_not_allowed(self):
        self.assertEqual(self.client.post("/healthz/").status_code, 405)


# ---------------------------------------------------------------------------
# 3. Sentry
# ---------------------------------------------------------------------------

class SentryInitTests(SimpleTestCase):
    def _reload_settings(self, **env):
        import bookshop.settings as conf

        with mock.patch.dict(os.environ, env, clear=False), mock.patch(
            "sentry_sdk.init"
        ) as init:
            importlib.reload(conf)
        importlib.reload(conf)  # restore the module to the ambient environment
        return init

    def test_not_initialised_without_a_dsn(self):
        init = self._reload_settings(SENTRY_DSN="")
        init.assert_not_called()

    def test_initialised_with_safe_defaults_when_dsn_is_set(self):
        init = self._reload_settings(SENTRY_DSN="https://key@o0.ingest.example/1")
        init.assert_called_once()
        kwargs = init.call_args.kwargs
        self.assertEqual(kwargs["dsn"], "https://key@o0.ingest.example/1")
        self.assertIs(kwargs["send_default_pii"], False)
        self.assertEqual(kwargs["traces_sample_rate"], 0.0)


# ---------------------------------------------------------------------------
# 4. Object storage
# ---------------------------------------------------------------------------

class FakeRemoteStorage(InMemoryStorage):
    """Quacks like a remote storage: not a FileSystemStorage, presigned urls."""

    def url(self, name, parameters=None, expire=None, http_method=None):
        self.last_expire = expire
        return f"https://bucket.example/{name}?X-Amz-Expires={expire}&X-Amz-Signature=abc"


class ObjectStorageTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")

    def test_local_storage_still_streams_bytes(self):
        self.auth(self.alice)
        r = self.client.get(f"/api/books/{self.book.id}/file/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(b"".join(r.streaming_content), PDF_BYTES)

    def test_remote_storage_redirects_owner_to_a_5_minute_presigned_url(self):
        remote = FakeRemoteStorage()
        field = Book._meta.get_field("pdf_file")
        with mock.patch.object(field, "storage", remote):
            book = Book.objects.get(pk=self.book.pk)
            book.pdf_file.storage.save("pdfs/t.pdf", ContentFile(PDF_BYTES))
            self.auth(self.alice)
            r = self.client.get(f"/api/books/{book.id}/file/")
        self.assertEqual(r.status_code, 302)
        self.assertIn("https://bucket.example/", r["Location"])
        self.assertEqual(remote.last_expire, 300)
        self.assertEqual(r["Cache-Control"], "private, no-store")
        self.assertEqual(r["Referrer-Policy"], "no-referrer")

    def test_remote_storage_still_checks_ownership_first(self):
        remote = FakeRemoteStorage()
        field = Book._meta.get_field("pdf_file")
        with mock.patch.object(field, "storage", remote):
            self.auth(self.bob)  # owns nothing
            r = self.client.get(f"/api/books/{self.book.id}/file/")
        self.assertEqual(r.status_code, 403)
        self.assertNotIn("Location", r)

    def test_protected_storage_factory_follows_the_settings(self):
        from storages.backends.s3 import S3Storage

        self.assertNotIsInstance(get_protected_storage(), S3Storage)
        opts = {
            "bucket_name": "private-bkt", "location": "protected/", "default_acl": "private",
            "querystring_auth": True, "querystring_expire": 300,
            "endpoint_url": "https://acct.r2.cloudflarestorage.com",
        }
        with override_settings(PROTECTED_S3_OPTIONS=opts):
            storage = get_protected_storage()
        self.assertIsInstance(storage, S3Storage)
        self.assertEqual(storage.bucket_name, "private-bkt")
        self.assertEqual(storage.location, "protected/")
        self.assertTrue(storage.querystring_auth)

    def test_thumbnail_is_built_through_the_storage_api_not_local_paths(self):
        mem_cover, mem_thumb = InMemoryStorage(), InMemoryStorage()
        cover_f, thumb_f = Book._meta.get_field("cover_image"), Book._meta.get_field("cover_thumb")
        with mock.patch.object(cover_f, "storage", mem_cover), mock.patch.object(
            thumb_f, "storage", mem_thumb
        ):
            book = Book(
                title="Remote cover", price="1.00", published=date(2024, 1, 1), author=self.author,
            )
            book.cover_image.save("c.png", ContentFile(png_bytes()), save=False)
            book.save()
            book.refresh_from_db()
            self.assertTrue(book.cover_thumb.name.endswith(".webp"))
            self.assertTrue(mem_thumb.exists(book.cover_thumb.name))
            # ...and the management command rebuilds it the same way.
            Book.objects.filter(pk=book.pk).update(cover_thumb="")
            from django.core.management import call_command

            call_command("backfill_cover_thumbs", stdout=io.StringIO())
            book.refresh_from_db()
            self.assertTrue(book.cover_thumb)

    def test_thumbnail_uses_webp_method_4(self):
        seen = {}
        real_save = Image.Image.save

        def spy(self_, fp, format=None, **params):
            if format == "WEBP":
                seen.update(params)
            return real_save(self_, fp, format, **params)

        book = Book(title="Thumb", price="1.00", published=date(2024, 1, 1), author=self.author)
        book.cover_image.save("t.png", ContentFile(png_bytes((300, 400))), save=False)
        with mock.patch.object(Image.Image, "save", spy):
            book.save()
        self.assertEqual(seen.get("method"), 4)


class ObjectStorageSettingsTests(SimpleTestCase):
    ENV = {
        "AWS_STORAGE_BUCKET_NAME": "pub", "AWS_S3_ENDPOINT_URL": "https://acct.r2.example.com",
        "AWS_S3_CUSTOM_DOMAIN": "cdn.example.com", "AWS_ACCESS_KEY_ID": "k",
        "AWS_SECRET_ACCESS_KEY": "s", "AWS_S3_REGION_NAME": "auto",
    }
    # Production mode refuses to load without a real secret key.
    PROD = {"DJANGO_DEBUG": "False", "DJANGO_SECRET_KEY": "test-only-" + "x" * 50}

    def load(self, **env):
        import bookshop.settings as conf

        with mock.patch.dict(os.environ, env):
            importlib.reload(conf)
            snapshot = SimpleNamespace(
                STORAGES=dict(conf.STORAGES), PROTECTED=conf.PROTECTED_S3_OPTIONS,
                MEDIA_URL=conf.MEDIA_URL, ON=conf.USE_OBJECT_STORAGE,
            )
        importlib.reload(conf)
        return snapshot

    def test_off_by_default(self):
        snap = self.load(AWS_STORAGE_BUCKET_NAME="", DJANGO_DEBUG="True", DJANGO_MEDIA_IN_DB="")
        self.assertFalse(snap.ON)
        self.assertIsNone(snap.PROTECTED)
        self.assertIn("FileSystemStorage", snap.STORAGES["default"]["BACKEND"])

    def test_production_without_bucket_keeps_public_media_in_database(self):
        env = dict(AWS_STORAGE_BUCKET_NAME="", **self.PROD)
        with mock.patch.dict(os.environ):
            os.environ.pop("DJANGO_MEDIA_IN_DB", None)
            snap = self.load(**env)
        self.assertEqual(
            snap.STORAGES["default"]["BACKEND"], "store.db_storage.DatabaseBackedStorage"
        )
        snap = self.load(**env, DJANGO_MEDIA_IN_DB="False")
        self.assertIn("FileSystemStorage", snap.STORAGES["default"]["BACKEND"])

    def test_bucket_wins_over_database_media(self):
        snap = self.load(**self.ENV, **self.PROD, DJANGO_MEDIA_IN_DB="True")
        self.assertEqual(snap.STORAGES["default"]["BACKEND"], "storages.backends.s3.S3Storage")

    def test_bucket_switches_public_and_protected_storage(self):
        snap = self.load(**self.ENV)
        self.assertEqual(snap.STORAGES["default"]["BACKEND"], "storages.backends.s3.S3Storage")
        public = snap.STORAGES["default"]["OPTIONS"]
        self.assertEqual(public["custom_domain"], "cdn.example.com")
        self.assertFalse(public["querystring_auth"])
        prot = snap.PROTECTED
        self.assertEqual(prot["bucket_name"], "pub")
        self.assertEqual(prot["location"], "protected/")  # same bucket -> private prefix
        self.assertEqual(prot["default_acl"], "private")
        self.assertTrue(prot["querystring_auth"])
        self.assertEqual(prot["querystring_expire"], 300)
        self.assertIsNone(prot["custom_domain"])  # never presign against the public CDN
        self.assertEqual(prot["endpoint_url"], "https://acct.r2.example.com")
        self.assertEqual(snap.MEDIA_URL, "https://cdn.example.com/")

    def test_separate_private_bucket(self):
        prot = self.load(**self.ENV, AWS_PROTECTED_BUCKET_NAME="paid", AWS_PROTECTED_DEFAULT_ACL="").PROTECTED
        self.assertEqual((prot["bucket_name"], prot["location"], prot["default_acl"]), ("paid", "", None))

    def test_presigned_url_targets_the_bucket_not_the_cdn(self):
        from storages.backends.s3 import S3Storage

        prot = self.load(**self.ENV).PROTECTED
        url = S3Storage(**prot).url("pdfs/x.pdf", expire=300)
        self.assertTrue(url.startswith("https://acct.r2.example.com/pub/protected/pdfs/x.pdf?"))
        self.assertIn("X-Amz-Expires=300", url)


# ---------------------------------------------------------------------------
# 6. Startup config audit
# ---------------------------------------------------------------------------

def fake_conf(**over):
    base = dict(
        DEBUG=False,
        EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend",
        EMAIL_HOST_USER="u", EMAIL_HOST_PASSWORD="p",
        RAZORPAY_KEY_ID="k", RAZORPAY_KEY_SECRET="s", PAYMENTS_DEV_CHECKOUT=False,
        CACHES={"default": {"BACKEND": "django.core.cache.backends.redis.RedisCache"}},
        USE_OBJECT_STORAGE=True,
    )
    base.update(over)
    return SimpleNamespace(**base)


class ConfigAuditTests(SimpleTestCase):
    def test_clean_production_config_has_no_warnings(self):
        self.assertEqual(config_checks.production_warnings(fake_conf()), [])

    def test_debug_is_always_quiet(self):
        self.assertEqual(
            config_checks.production_warnings(
                fake_conf(DEBUG=True, RAZORPAY_KEY_ID="", USE_OBJECT_STORAGE=False)
            ),
            [],
        )

    def test_each_gap_is_reported(self):
        text = "\n".join(
            config_checks.production_warnings(
                fake_conf(
                    EMAIL_HOST_USER="", RAZORPAY_KEY_SECRET="",
                    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
                    USE_OBJECT_STORAGE=False,
                )
            )
        )
        for needle in ("DJANGO_EMAIL_HOST_USER", "Razorpay", "DJANGO_REDIS_URL", "AWS_STORAGE_BUCKET_NAME"):
            self.assertIn(needle, text)

    def test_database_media_warns_only_about_book_files(self):
        text = "\n".join(
            config_checks.production_warnings(
                fake_conf(USE_OBJECT_STORAGE=False, MEDIA_IN_DATABASE=True)
            )
        )
        self.assertIn("PDFs, audio and video", text)
        self.assertIn("kept in the database", text)

    def test_console_mail_backend_is_reported(self):
        out = config_checks.production_warnings(
            fake_conf(EMAIL_BACKEND="django.core.mail.backends.console.EmailBackend")
        )
        self.assertTrue(any("DJANGO_EMAIL_HOST is not set" in line for line in out))

    def test_logging_is_silent_under_the_test_runner_and_warns_otherwise(self):
        with mock.patch.object(config_checks, "production_warnings", return_value=["x"]):
            with self.assertNoLogs("store.config", "WARNING"):
                config_checks.log_production_warnings()  # "test" is in sys.argv here
            with mock.patch.object(config_checks.sys, "argv", ["gunicorn"]):
                with self.assertLogs("store.config", "WARNING") as cm:
                    config_checks.log_production_warnings()
        self.assertIn("Config: x", cm.output[0])


# ---------------------------------------------------------------------------
# 7. Query counts
# ---------------------------------------------------------------------------

class BookDetailQueryTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        for i in range(8):
            rel = Book.objects.create(
                title=f"Related {i}", price="1.00", published=date(2024, 1, 1),
                author=self.author, is_published=True,
            )
            self.book.related_books.add(rel)
            Review.objects.create(user=self.bob, book=rel, rating=4)
        for i in range(3):
            BookLink.objects.create(book=self.book, title=f"L{i}", url=f"https://e.example/{i}")
        quiz = Quiz.objects.create(book=self.book)
        q = QuizQuestion.objects.create(quiz=quiz, text="2+2?")
        QuizChoice.objects.create(question=q, text="4", is_correct=True)
        QuizChoice.objects.create(question=q, text="5")
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.book.video_url = "https://www.youtube.com/watch?v=abc"
        self.book.save()

    def test_detail_runs_a_bounded_number_of_queries(self):
        self.auth(self.alice)
        with CaptureQueriesContext(connection) as ctx:
            r = self.client.get(f"/api/books/{self.book.id}/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(r.data["related_books"]), 8)
        self.assertEqual(len(r.data["links"]), 3)
        self.assertTrue(r.data["has_quiz"])
        self.assertTrue(r.data["is_owned"])
        self.assertTrue(r.data["video_url"])  # owner sees the external link
        self.assertLessEqual(len(ctx), 14, [q["sql"][:90] for q in ctx])

    def test_related_cards_carry_rating_and_ownership_without_extra_queries(self):
        rel = self.book.related_books.first()
        Purchase.objects.create(user=self.alice, book=rel, price_paid="1.00")
        self.auth(self.alice)
        r = self.client.get(f"/api/books/{self.book.id}/")
        card = next(b for b in r.data["related_books"] if b["id"] == rel.id)
        self.assertTrue(card["is_owned"])
        self.assertEqual(card["average_rating"], 4.0)
        others = [b for b in r.data["related_books"] if b["id"] != rel.id]
        self.assertTrue(all(not b["is_owned"] for b in others))

    def test_anonymous_detail_is_cheap_too(self):
        with CaptureQueriesContext(connection) as ctx:
            r = self.client.get(f"/api/books/{self.book.id}/")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.data["is_owned"])
        self.assertEqual(r.data["video_url"], "")
        self.assertLessEqual(len(ctx), 14)


class CollectionQueryTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        pub_user = User.objects.create_user("pubby", password="x" * 12)
        self.pub = Publisher.objects.create(
            user=pub_user, display_name="Pub", status=Publisher.Status.APPROVED
        )

    def _collection(self, n, **kw):
        c = Collection.objects.create(title=f"Shelf{Collection.objects.count()}", **kw)
        for i in range(n):
            b = Book.objects.create(
                title=f"S{c.pk}-{i}", price="1.00", published=date(2024, 1, 1),
                author=self.author, publisher=self.pub, is_published=True,
            )
            CollectionItem.objects.create(collection=c, book=b, position=i)
        return c

    def _count(self, url):
        with CaptureQueriesContext(connection) as ctx:
            r = self.client.get(url)
        self.assertEqual(r.status_code, 200)
        return len(ctx)

    def test_detail_does_not_query_a_publisher_per_book(self):
        small = self._collection(2, is_published=True)
        big = self._collection(10, is_published=True)
        self.auth(self.alice)
        a = self._count(f"/api/collections/{small.slug}/")
        b = self._count(f"/api/collections/{big.slug}/")
        self.assertEqual(a, b)

    def test_featured_and_mine_are_flat_in_the_number_of_books(self):
        c = self._collection(2, is_published=True, is_featured=True)
        self.auth(self.alice)
        CollectionPurchase.objects.create(user=self.alice, collection=c, price_paid="1.00")
        feat1, mine1 = self._count("/api/collections/featured/"), self._count("/api/collections/mine/")
        big = self._collection(10, is_published=True, is_featured=True)
        CollectionPurchase.objects.create(user=self.alice, collection=big, price_paid="1.00")
        # one more collection adds no per-book queries: only prefetch-shaped growth (0)
        self.assertEqual(self._count("/api/collections/featured/"), feat1)
        self.assertEqual(self._count("/api/collections/mine/"), mine1)

    def test_preview_covers_prefer_the_thumbnail(self):
        c = self._collection(1, is_published=True)
        book = c.items.first().book
        book.cover_image.save("full.png", ContentFile(png_bytes((300, 400))), save=False)
        book.save()
        book.refresh_from_db()
        self.assertTrue(book.cover_thumb)
        r = self.client.get(f"/api/collections/{c.slug}/")
        (url,) = r.data["preview_covers"]
        self.assertIn("thumb", url)


class LibraryQueryTests(BaseAPITest):
    def _book(self, title, **kw):
        return Book.objects.create(
            title=title, price="1.00", published=date(2024, 1, 1), author=self.author,
            is_published=kw.pop("is_published", True), **kw,
        )

    def test_constant_queries_and_db_side_paging(self):
        self.auth(self.alice)
        for i in range(30):
            Purchase.objects.create(user=self.alice, book=self._book(f"P{i}"), price_paid="1.00")
        with CaptureQueriesContext(connection) as ctx:
            r = self.client.get("/api/library/?page=2&page_size=10")
        self.assertEqual((r.data["count"], len(r.data["results"])), (30, 10))
        self.assertLessEqual(len(ctx), 7, [q["sql"][:80] for q in ctx])
        # Only the requested page's books were loaded from the database.
        book_selects = [q["sql"] for q in ctx if 'FROM "store_book"' in q["sql"] and "COUNT" not in q["sql"]]
        self.assertEqual(len(book_selects), 1)

    def test_strongest_source_wins_and_ordering_is_newest_first(self):
        self.auth(self.alice)
        bought, in_bundle, free_only, draft_free = (
            self._book("Bought"), self._book("Bundle"), self._book("Free"),
            self._book("DraftFree", is_published=False),
        )
        bundle = Collection.objects.create(title="Bundle", price="5.00")
        CollectionItem.objects.create(collection=bundle, book=bought)
        CollectionItem.objects.create(collection=bundle, book=in_bundle)
        shelf = Collection.objects.create(title="Open", is_open=True)
        for b in (bought, in_bundle, free_only, draft_free):
            CollectionItem.objects.create(collection=shelf, book=b)
        now = timezone.now()
        Purchase.objects.create(user=self.alice, book=bought, price_paid="1.00")
        CollectionPurchase.objects.create(user=self.alice, collection=bundle, price_paid="5.00")
        Purchase.objects.filter(book=bought).update(purchased_at=now - timedelta(days=3))
        CollectionPurchase.objects.filter(collection=bundle).update(purchased_at=now - timedelta(days=1))
        Collection.objects.filter(pk=shelf.pk).update(created_at=now - timedelta(days=9))
        r = self.client.get("/api/library/")
        rows = {e["book"]["title"]: e for e in r.data["results"]}
        self.assertEqual(set(rows), {"Bought", "Bundle", "Free"})  # no free draft
        self.assertEqual(rows["Bought"]["source"], "purchase")
        self.assertEqual(rows["Bundle"]["source"], "collection")
        self.assertEqual(rows["Free"]["source"], "free")
        self.assertEqual(
            [e["book"]["title"] for e in r.data["results"]], ["Bundle", "Bought", "Free"]
        )
        self.assertEqual(list(r.data), ["count", "next", "previous", "results"])


class ListPayloadTests(BaseAPITest):
    def test_list_truncates_description_detail_keeps_it(self):
        text = "word " * 200
        Book.objects.filter(pk=self.book.pk).update(description=text)
        listed = next(
            b for b in self.client.get("/api/books/").data["results"] if b["id"] == self.book.id
        )
        self.assertLessEqual(len(listed["description"]), 241)
        self.assertTrue(listed["description"].endswith("\u2026"))
        self.assertEqual(self.client.get(f"/api/books/{self.book.id}/").data["description"], text)

    def test_short_descriptions_are_untouched(self):
        Book.objects.filter(pk=self.book.pk).update(description="Short.")
        listed = next(
            b for b in self.client.get("/api/books/").data["results"] if b["id"] == self.book.id
        )
        self.assertEqual(listed["description"], "Short.")

    def test_author_nested_books_are_capped_to_the_newest_12(self):
        for i in range(15):
            Book.objects.create(
                title=f"Old{i}", price="1.00", published=date(2000, 1, 1) + timedelta(days=i),
                author=self.author, is_published=True,
            )
        r = self.client.get(f"/api/authors/{self.author.id}/")
        books = r.data["books"]
        self.assertEqual(len(books), 12)
        self.assertEqual(books[0]["published"], "2024-01-01")  # the setUp book is newest

    def test_new_indexes_exist(self):
        def indexed(model, *cols):
            with connection.cursor() as cur:
                cons = connection.introspection.get_constraints(cur, model._meta.db_table)
            return any(c["index"] and list(c["columns"]) == list(cols) for c in cons.values())

        from .models import Author

        self.assertTrue(indexed(Purchase, "user_id", "purchased_at"))
        self.assertTrue(indexed(Publisher, "status"))
        self.assertTrue(indexed(Author, "name"))
        self.assertTrue(indexed(Book, "review_status"))


# ---------------------------------------------------------------------------
# 10. Upload sniffing
# ---------------------------------------------------------------------------

class UploadSniffTests(SimpleTestCase):
    def ok(self, name, data, kind):
        f = upload(name, data)
        self.assertIs(_validate_upload(f, kind), f)
        self.assertEqual(f.read(), data)  # position restored

    def bad(self, name, data, kind):
        with self.assertRaises(serializers.ValidationError) as cm:
            _validate_upload(upload(name, data), kind)
        self.assertIn("doesn't look like a real", str(cm.exception.detail[0]))

    def test_pdf(self):
        self.ok("a.pdf", PDF_BYTES, "pdf")
        self.ok("a.pdf", b"\n\n" + PDF_BYTES, "pdf")  # banner junk before %PDF- is legal
        self.bad("a.pdf", b"MZ\x90\x00 not a pdf", "pdf")
        self.bad("a.pdf", b"x" * 2000 + b"%PDF-1.4", "pdf")  # beyond the first 1024 bytes

    def test_audio_signatures(self):
        self.ok("a.mp3", MP3, "audio")
        self.ok("a.mp3", b"\xff\xfb\x90\x00" + b"\x00" * 32, "audio")
        self.ok("a.m4a", MP4, "audio")
        self.ok("a.ogg", b"OggS" + b"\x00" * 32, "audio")
        self.ok("a.wav", b"RIFF\x24\x00\x00\x00WAVEfmt ", "audio")
        self.ok("a.aac", b"fLaC" + b"\x00" * 16, "audio")  # FLAC bytes under an allowed ext
        self.bad("a.mp3", b"<html>nope</html>", "audio")
        self.bad("a.wav", b"RIFF\x24\x00\x00\x00AVI LIST", "audio")

    def test_video_signatures(self):
        self.ok("v.mp4", MP4, "video")
        self.ok("v.mov", b"\x00\x00\x00\x14ftypqt  ", "video")
        self.ok("v.webm", WEBM, "video")
        self.bad("v.mp4", b"MZ" + b"\x00" * 40, "video")

    def test_images_are_left_to_pillow(self):
        f = upload("c.png", b"whatever")
        self.assertIs(_validate_upload(f, "image"), f)


class UploadApiSniffTests(PublisherBase):
    def test_admin_upload_of_a_fake_pdf_is_a_clear_400(self):
        self.auth(self.staff)
        r = self.client.post(
            "/api/books/",
            {"title": "X", "author_name": "A", "price": "1.00", "published": "2024-01-01",
             "pdf_file": upload("fake.pdf", b"MZ not a pdf")},
            format="multipart",
        )
        self.assertEqual(r.status_code, 400)
        self.assertIn("doesn't look like a real PDF", str(r.data["pdf_file"]))

    def test_publisher_upload_of_a_fake_mp3_is_rejected_and_a_real_one_accepted(self):
        self.make_publisher()
        self.auth(self.pub_user)
        base = {"title": "T", "author_name": "Jane", "price": "10.00"}
        bad = self.client.post(
            "/api/publisher/books/", {**base, "audio_file": upload("a.mp3", b"junk junk")},
            format="multipart",
        )
        self.assertEqual(bad.status_code, 400)
        self.assertIn("audio_file", bad.data)
        good = self.client.post(
            "/api/publisher/books/", {**base, "audio_file": upload("a.mp3", MP3)},
            format="multipart",
        )
        self.assertEqual(good.status_code, 201, good.data)


# ---------------------------------------------------------------------------
# 11. Publisher video_url allow-list
# ---------------------------------------------------------------------------

class VideoUrlAllowListTests(PublisherBase):
    def setUp(self):
        super().setUp()
        self.make_publisher()

    def create(self, url):
        self.auth(self.pub_user)
        return self.client.post(
            "/api/publisher/books/",
            {"title": "V", "author_name": "Jane", "price": "10.00", "video_url": url},
            format="multipart",
        )

    def test_allowed_hosts_pass(self):
        for url in (
            "https://www.youtube.com/watch?v=abc",
            "https://youtu.be/abc",
            "https://m.youtube.com/watch?v=abc",
            "https://www.youtube-nocookie.com/embed/abc",
            "https://player.vimeo.com/video/123",
            "https://vimeo.com/123",
        ):
            with self.subTest(url=url):
                self.assertEqual(self.create(url).status_code, 201)

    def test_other_hosts_plain_http_and_lookalikes_fail(self):
        for url in (
            "https://evil.example/v.mp4",
            "http://www.youtube.com/watch?v=abc",
            "https://youtube.com.evil.example/x",
            "https://notyoutube.com/x",
        ):
            with self.subTest(url=url):
                r = self.create(url)
                self.assertEqual(r.status_code, 400)
                self.assertIn("video_url", r.data)

    @override_settings(VIDEO_URL_ALLOWED_HOSTS=["cdn.example.org"])
    def test_allow_list_is_a_setting(self):
        self.assertEqual(self.create("https://cdn.example.org/v").status_code, 201)
        self.assertEqual(self.create("https://vimeo.com/1").status_code, 400)

    def test_admin_is_unrestricted(self):
        self.auth(self.staff)
        r = self.client.post(
            "/api/books/",
            {"title": "A", "author_name": "A", "price": "1.00", "published": "2024-01-01",
             "video_url": "https://cdn.anywhere.example/v.mp4"},
            format="multipart",
        )
        self.assertEqual(r.status_code, 201, r.data)


# ---------------------------------------------------------------------------
# 12 / 13. Media throttles, ticket log, conditional headers
# ---------------------------------------------------------------------------

class MediaThrottleAndLogTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)

    def ticket(self, kind="pdf"):
        return self.client.post(f"/api/books/{self.book.id}/media-ticket/", {"kind": kind}, format="json")

    def test_default_rates_are_configured(self):
        self.assertEqual(MediaTicketThrottle.THROTTLE_RATES["media_ticket"], "60/min")
        self.assertEqual(MediaStreamThrottle.THROTTLE_RATES["media_stream"], "300/min")

    def test_ticket_endpoint_is_throttled_per_user(self):
        rates = {**MediaTicketThrottle.THROTTLE_RATES, "media_ticket": "2/min"}
        with mock.patch.object(MediaTicketThrottle, "THROTTLE_RATES", rates):
            self.assertEqual(self.ticket().status_code, 200)
            self.assertEqual(self.ticket().status_code, 200)
            self.assertEqual(self.ticket().status_code, 429)
            self.auth(self.bob)  # another user has their own bucket
            self.assertEqual(
                self.client.post(f"/api/books/{self.book.id}/media-ticket/", {"kind": "pdf"}, format="json").status_code,
                403,  # not throttled, just not an owner
            )

    def test_stream_endpoint_is_throttled_by_ticket_owner(self):
        ticket = self.ticket().data["ticket"]
        self.logout()
        rates = {**MediaStreamThrottle.THROTTLE_RATES, "media_stream": "3/min"}
        with mock.patch.object(MediaStreamThrottle, "THROTTLE_RATES", rates):
            codes = [
                self.client.get(f"/api/books/{self.book.id}/file/?ticket={ticket}",
                                HTTP_RANGE="bytes=0-9").status_code
                for _ in range(4)
            ]
        self.assertEqual(codes, [206, 206, 206, 429])

    def test_many_range_requests_fit_the_default_stream_budget(self):
        ticket = self.ticket().data["ticket"]
        self.logout()
        for _ in range(70):  # more than the 60/min anonymous default would allow
            r = self.client.get(f"/api/books/{self.book.id}/file/?ticket={ticket}", HTTP_RANGE="bytes=0-4")
            self.assertEqual(r.status_code, 206)

    def test_ticket_issue_is_logged_with_user_book_and_kind(self):
        with self.assertLogs("store.media", "INFO") as cm:
            self.ticket("pdf")
        self.assertEqual(
            cm.output[0].split(":", 2)[2],
            f"media_ticket user_id={self.alice.pk} book_id={self.book.id} kind=pdf",
        )

    def test_refused_ticket_is_not_logged(self):
        self.auth(self.bob)
        with self.assertNoLogs("store.media", "INFO"):
            self.client.post(f"/api/books/{self.book.id}/media-ticket/", {"kind": "pdf"}, format="json")


class ConditionalMediaTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)
        self.url = f"/api/books/{self.book.id}/file/"

    def test_validators_and_hardening_headers_on_200(self):
        r = self.client.get(self.url)
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r["ETag"].startswith('W/"'))
        self.assertTrue(r["Last-Modified"])
        self.assertEqual(r["Cache-Control"], "private, no-store")
        self.assertEqual(r["X-Content-Type-Options"], "nosniff")
        self.assertEqual(r["Referrer-Policy"], "no-referrer")

    def test_if_none_match_gets_a_304(self):
        etag = self.client.get(self.url)["ETag"]
        r = self.client.get(self.url, HTTP_IF_NONE_MATCH=etag)
        self.assertEqual(r.status_code, 304)
        self.assertEqual(r["Cache-Control"], "private, no-store")
        self.assertEqual(self.client.get(self.url, HTTP_IF_NONE_MATCH='W/"0-0"').status_code, 200)

    def test_if_modified_since_gets_a_304(self):
        lm = self.client.get(self.url)["Last-Modified"]
        self.assertEqual(self.client.get(self.url, HTTP_IF_MODIFIED_SINCE=lm).status_code, 304)

    def test_range_responses_carry_the_same_validators(self):
        etag = self.client.get(self.url)["ETag"]
        r = self.client.get(self.url, HTTP_RANGE="bytes=0-3")
        self.assertEqual(r.status_code, 206)
        self.assertEqual(r["ETag"], etag)
        self.assertTrue(r["Last-Modified"])

    def test_etag_changes_when_the_file_changes(self):
        etag = self.client.get(self.url)["ETag"]
        path = self.book.pdf_file.path
        os.utime(path, (time.time() + 100, time.time() + 100))
        with open(path, "ab") as fh:
            fh.write(b"more")
        self.assertNotEqual(self.client.get(self.url)["ETag"], etag)

    def test_unowned_still_forbidden_even_with_matching_etag(self):
        etag = self.client.get(self.url)["ETag"]
        self.auth(self.bob)
        self.assertEqual(self.client.get(self.url, HTTP_IF_NONE_MATCH=etag).status_code, 403)


# ---------------------------------------------------------------------------
# 14. Offline manifest
# ---------------------------------------------------------------------------

class OfflineManifestTests(BaseAPITest):
    URL = "/api/library/offline-manifest/"

    def items(self, user=None):
        if user:
            self.auth(user)
        r = self.client.get(self.URL)
        self.assertEqual(r.status_code, 200)
        return r, {i["book_id"]: i for i in r.data["items"]}

    def test_requires_login(self):
        self.assertEqual(self.client.get(self.URL).status_code, 401)

    def test_non_owner_gets_nothing_and_owner_gets_files(self):
        _, items = self.items(self.alice)
        self.assertEqual(items, {})
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        r, items = self.items()
        item = items[self.book.id]
        self.assertEqual(set(r.data), {"generated_at", "items"})
        self.assertEqual(item["title"], "Owned Title")
        self.assertEqual(
            [(k["kind"], k["path"]) for k in item["kinds"]],
            [("pdf", f"/api/books/{self.book.id}/file/")],
        )
        self.assertEqual(item["kinds"][0]["size"], len(PDF_BYTES))
        self.assertTrue(item["kinds"][0]["version"])
        self.assertFalse(item["external_video"])
        for key in ("book_id", "title", "cover_thumb", "updated_at", "kinds", "external_video"):
            self.assertIn(key, item)
        timezone.datetime.fromisoformat(item["updated_at"])
        timezone.datetime.fromisoformat(r.data["generated_at"])

    def test_response_is_private_no_cache(self):
        r, _ = self.items(self.alice)
        self.assertEqual(r["Cache-Control"], "private, no-cache")

    def test_refund_removes_the_book(self):
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        _, items = self.items(self.alice)
        self.assertIn(self.book.id, items)
        Purchase.objects.filter(user=self.alice).delete()  # what a refund does (commerce.revoke)
        _, items = self.items()
        self.assertEqual(items, {})

    def test_real_refund_path(self):
        from . import commerce

        pay = Payment.objects.create(
            user=self.alice, kind=Payment.Kind.BOOK, book=self.book, amount="9.99",
            gateway=Payment.Gateway.RAZORPAY, gateway_order_id="order_m1",
            status=Payment.Status.CREATED,
        )
        pay = commerce.complete_payment(pay, gateway_payment_id="pay_x")
        _, items = self.items(self.alice)
        self.assertIn(self.book.id, items)
        commerce.mark_refunded(pay, refunded_paise=payments.to_paise(pay.amount))
        _, items = self.items()
        self.assertNotIn(self.book.id, items)

    def test_free_shelf_bundle_publisher_and_staff_entitlements(self):
        free = Book.objects.create(
            title="Free", price="0", published=date(2024, 1, 1), author=self.author, is_published=True
        )
        shelf = Collection.objects.create(title="Open", is_open=True)
        CollectionItem.objects.create(collection=shelf, book=free)
        bundled = Book.objects.create(
            title="Bundled", price="5", published=date(2024, 1, 1), author=self.author, is_published=True
        )
        bundle = Collection.objects.create(title="Pack", price="5.00")
        CollectionItem.objects.create(collection=bundle, book=bundled)
        CollectionPurchase.objects.create(user=self.alice, collection=bundle, price_paid="5.00")
        _, items = self.items(self.alice)
        self.assertEqual(set(items), {free.id, bundled.id})
        # a publisher sees their own (even unpublished) books
        pub_user = User.objects.create_user("pubm", password="x" * 12)
        pub = Publisher.objects.create(user=pub_user, display_name="P", status="approved")
        mine = Book.objects.create(
            title="Mine", price="5", published=date(2024, 1, 1), author=self.author,
            publisher=pub, is_published=False,
        )
        _, items = self.items(pub_user)
        self.assertIn(mine.id, items)
        self.assertNotIn(self.book.id, items)
        # staff can read everything
        _, items = self.items(self.staff)
        self.assertTrue({self.book.id, free.id, mine.id} <= set(items))

    def test_external_video_only_book_has_no_video_kind(self):
        Purchase.objects.create(user=self.alice, book=self.make_video_book(), price_paid="1.00")
        _, items = self.items(self.alice)
        (item,) = items.values()
        self.assertTrue(item["external_video"])
        self.assertEqual(item["kinds"], [])

    def make_video_book(self):
        return Book.objects.create(
            title="Ext", price="1.00", published=date(2024, 1, 1), author=self.author,
            is_published=True, video_url="https://youtu.be/abc",
        )

    def test_uploaded_audio_and_video_are_listed_and_missing_files_skipped(self):
        b = Book.objects.create(
            title="AV", price="1.00", published=date(2024, 1, 1), author=self.author, is_published=True
        )
        b.audio_file.save("a.mp3", ContentFile(MP3), save=False)
        b.video_file.save("v.mp4", ContentFile(MP4), save=False)
        b.pdf_file.save("p.pdf", ContentFile(PDF_BYTES), save=False)
        b.save()
        Purchase.objects.create(user=self.alice, book=b, price_paid="1.00")
        _, items = self.items(self.alice)
        kinds = {k["kind"]: k for k in items[b.id]["kinds"]}
        self.assertEqual(set(kinds), {"pdf", "audio", "video"})
        self.assertEqual(kinds["audio"]["path"], f"/api/books/{b.id}/audio/")
        self.assertEqual(kinds["video"]["path"], f"/api/books/{b.id}/video/")
        old_version = kinds["audio"]["version"]
        # file vanishes from disk -> no longer advertised
        os.remove(b.pdf_file.path)
        _, items = self.items()
        self.assertEqual({k["kind"] for k in items[b.id]["kinds"]}, {"audio", "video"})
        # file replaced -> version changes
        with open(b.audio_file.path, "ab") as fh:
            fh.write(b"extra bytes")
        _, items = self.items()
        new = {k["kind"]: k for k in items[b.id]["kinds"]}["audio"]["version"]
        self.assertNotEqual(old_version, new)

    def test_capped_at_500_and_unpaginated(self):
        books = Book.objects.bulk_create(
            [
                Book(title=f"B{i}", price="1.00", published=date(2024, 1, 1), author=self.author,
                     is_published=True)
                for i in range(505)
            ]
        )
        Purchase.objects.bulk_create(
            [Purchase(user=self.alice, book=b, price_paid="1.00") for b in books]
        )
        r, items = self.items(self.alice)
        self.assertEqual(len(r.data["items"]), 500)
        self.assertNotIn("next", r.data)

    def test_query_count_is_flat(self):
        for i in range(5):
            b = Book.objects.create(
                title=f"Q{i}", price="1.00", published=date(2024, 1, 1), author=self.author, is_published=True
            )
            Purchase.objects.create(user=self.alice, book=b, price_paid="1.00")
        self.auth(self.alice)
        with CaptureQueriesContext(connection) as ctx:
            self.client.get(self.URL)
        self.assertLessEqual(len(ctx), 3)


# ---------------------------------------------------------------------------
# 15 / 16. Admin path and cache headers
# ---------------------------------------------------------------------------

class AdminPathTests(SimpleTestCase):
    def tearDown(self):
        import bookshop.urls

        importlib.reload(bookshop.urls)
        clear_url_caches()

    def test_default_is_admin(self):
        from django.urls import reverse

        self.assertEqual(reverse("admin:index"), "/admin/")

    def test_path_comes_from_the_setting(self):
        import bookshop.urls
        from django.urls import reverse

        with override_settings(ADMIN_PATH="ops-9f3k/"):
            importlib.reload(bookshop.urls)
            clear_url_caches()
            self.assertEqual(reverse("admin:index"), "/ops-9f3k/")
            self.assertEqual(self.client.get("/ops-9f3k/login/").status_code, 200)
            self.assertEqual(self.client.get("/admin/login/").status_code, 404)

    def test_env_value_is_normalised(self):
        import bookshop.settings as conf

        with mock.patch.dict(os.environ, {"DJANGO_ADMIN_PATH": "/secret-panel"}):
            importlib.reload(conf)
            self.assertEqual(conf.ADMIN_PATH, "secret-panel/")
        importlib.reload(conf)
        self.assertEqual(conf.ADMIN_PATH, "admin/")


class ApiCacheHeaderTests(BaseAPITest):
    def test_healthz_is_outside_the_api_cache_policy(self):
        r = self.client.get("/healthz/")
        self.assertNotIn("Authorization", r.get("Vary", ""))
        self.assertIn("no-store", r["Cache-Control"])  # from never_cache, not the API rules
