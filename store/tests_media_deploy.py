"""Covers must survive a Render-style deploy (fresh, empty disk; DB keeps file names)
and be served in production, including with an absolute DJANGO_MEDIA_URL."""
import io
import os
import shutil
import tempfile

from django.core.files.storage import FileSystemStorage
from django.core.management import call_command
from django.http import HttpResponse
from django.test import RequestFactory, TestCase, override_settings
from PIL import Image

from bookshop.whitenoise import MediaWhiteNoiseMiddleware, media_mount_prefix
from store.management.commands.seed_covers import file_missing
from store.models import Author, Book

# These tests describe plain local-disk storage (a wipe loses the files). The
# database-backed storage, which survives a wipe, is covered in tests_db_media.py.
DISK_ONLY_STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedStaticFilesStorage"},
}


def _png_bytes():
    buf = io.BytesIO()
    Image.new("RGB", (60, 80), (120, 40, 200)).save(buf, "PNG")
    return buf.getvalue()


class _TempMedia:
    def setUp(self):
        super().setUp()
        self.media = tempfile.mkdtemp()
        self._override = override_settings(MEDIA_ROOT=self.media, MEDIA_URL="/media/")
        self._override.enable()

    def tearDown(self):
        self._override.disable()
        shutil.rmtree(self.media, ignore_errors=True)
        super().tearDown()

    def wipe_disk(self):
        """What Render does on every deploy: the media folder starts empty."""
        shutil.rmtree(self.media, ignore_errors=True)
        os.makedirs(self.media)


@override_settings(STORAGES=DISK_ONLY_STORAGES)
class DeployWipesDiskTests(_TempMedia, TestCase):
    def setUp(self):
        super().setUp()
        author = Author.objects.create(name="A. Writer")
        self.book = Book.objects.create(
            title="Wiped", author=author, price="5.00", is_published=True, published="2024-01-01"
        )
        call_command("seed_covers", stdout=io.StringIO())  # cover + thumbnail on disk
        self.book.refresh_from_db()

    def test_setup_has_cover_and_thumb_files(self):
        self.assertFalse(file_missing(self.book.cover_image))
        self.assertFalse(file_missing(self.book.cover_thumb))

    def test_build_steps_restore_cover_and_thumb_after_wipe(self):
        cover_name, thumb_name = self.book.cover_image.name, self.book.cover_thumb.name
        self.wipe_disk()
        self.book.refresh_from_db()
        # The DB still names the files, but they are gone: this is the broken state.
        self.assertEqual(self.book.cover_thumb.name, thumb_name)
        self.assertTrue(file_missing(self.book.cover_image))
        self.assertTrue(file_missing(self.book.cover_thumb))

        # The two always-run build.sh steps, in order.
        call_command("seed_covers", "--collections", stdout=io.StringIO())
        out = io.StringIO()
        call_command("backfill_cover_thumbs", stdout=out)

        self.book.refresh_from_db()
        self.assertFalse(file_missing(self.book.cover_image), cover_name)
        self.assertFalse(file_missing(self.book.cover_thumb))

    def test_backfill_rebuilds_missing_thumb_file_even_when_field_is_set(self):
        os.remove(self.book.cover_thumb.path)  # field set, file gone
        out = io.StringIO()
        call_command("backfill_cover_thumbs", stdout=out)
        self.book.refresh_from_db()
        self.assertFalse(file_missing(self.book.cover_thumb))
        self.assertIn("Thumbnails built: 1", out.getvalue())

    def test_backfill_reports_books_whose_cover_file_is_gone(self):
        self.wipe_disk()
        out = io.StringIO()
        call_command("backfill_cover_thumbs", stdout=out)
        self.assertIn("skipped (cover file missing): 1", out.getvalue())

    def test_seed_covers_keeps_existing_cover_files(self):
        before = self.book.cover_image.name
        with open(self.book.cover_image.path, "rb") as fh:
            original = fh.read()
        call_command("seed_covers", stdout=io.StringIO())
        self.book.refresh_from_db()
        self.assertEqual(self.book.cover_image.name, before)
        with open(self.book.cover_image.path, "rb") as fh:
            self.assertEqual(fh.read(), original)


class MediaMountPrefixTests(TestCase):
    def test_relative_and_absolute_urls_mount_the_path(self):
        local = FileSystemStorage(location=tempfile.gettempdir())
        self.assertEqual(media_mount_prefix("/media/", local), "/media/")
        self.assertEqual(media_mount_prefix("https://api.example.com/media/", local), "/media/")
        self.assertEqual(media_mount_prefix("https://api.example.com/media", local), "/media/")

    def test_remote_storage_mounts_nothing(self):
        class FakeS3:  # not a FileSystemStorage
            pass

        self.assertIsNone(media_mount_prefix("https://cdn.example.com/", FakeS3()))
        self.assertIsNone(media_mount_prefix("", FileSystemStorage(location=tempfile.gettempdir())))


@override_settings(STORAGES=DISK_ONLY_STORAGES)
class ProductionMediaServingTests(_TempMedia, TestCase):
    def _middleware(self):
        return MediaWhiteNoiseMiddleware(lambda request: HttpResponse("fell through", status=404))

    def _get(self, mw, path):
        return mw(RequestFactory().get(path))

    def _write(self, rel):
        path = os.path.join(self.media, *rel.split("/"))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as fh:
            fh.write(_png_bytes())

    @override_settings(DEBUG=False, WHITENOISE_AUTOREFRESH=False)
    def test_absolute_media_url_is_still_served(self):
        self._write("covers/cover_1.png")
        with override_settings(MEDIA_URL="https://api.example.com/media/"):
            mw = self._middleware()
        self.assertEqual(self._get(mw, "/media/covers/cover_1.png").status_code, 200)

    @override_settings(DEBUG=False, WHITENOISE_AUTOREFRESH=False)
    def test_file_created_after_startup_is_served(self):
        mw = self._middleware()  # index built now, the folder is empty
        self._write("covers/thumbs/thumb-9.png")  # e.g. a thumbnail built on save
        self.assertEqual(self._get(mw, "/media/covers/thumbs/thumb-9.png").status_code, 200)

    @override_settings(DEBUG=False, WHITENOISE_AUTOREFRESH=False)
    def test_missing_and_escaping_paths_fall_through(self):
        mw = self._middleware()
        self.assertEqual(self._get(mw, "/media/covers/nope.png").content, b"fell through")
        self.assertEqual(self._get(mw, "/media/../settings.py").content, b"fell through")
