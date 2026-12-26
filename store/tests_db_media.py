"""Public media kept in the database survives a Render-style disk wipe
(store/db_storage.py, bookshop/whitenoise.py, the media_to_db command)."""
import io
import os
import shutil
import tempfile
from unittest import mock

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.management import call_command
from django.http import HttpResponse
from django.test import RequestFactory, TestCase, override_settings
from PIL import Image

from bookshop.whitenoise import MediaWhiteNoiseMiddleware
from store.management.commands.seed_covers import file_missing
from store.models import Author, Book, StoredMediaFile

DB_STORAGES = {
    "default": {"BACKEND": "store.db_storage.DatabaseBackedStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedStaticFilesStorage"},
}


def _png_bytes(color=(120, 40, 200)):
    buf = io.BytesIO()
    Image.new("RGB", (60, 80), color).save(buf, "PNG")
    return buf.getvalue()


class _DbMedia:
    def setUp(self):
        super().setUp()
        self.media = tempfile.mkdtemp()
        self._override = override_settings(
            MEDIA_ROOT=self.media, MEDIA_URL="/media/", STORAGES=DB_STORAGES
        )
        self._override.enable()

    def tearDown(self):
        self._override.disable()
        shutil.rmtree(self.media, ignore_errors=True)
        super().tearDown()

    def wipe_disk(self):
        """What Render does on every deploy and when the instance sleeps."""
        shutil.rmtree(self.media, ignore_errors=True)
        os.makedirs(self.media)

    def on_disk(self, name):
        return os.path.isfile(os.path.join(self.media, *name.split("/")))


class DatabaseBackedStorageTests(_DbMedia, TestCase):
    def test_save_keeps_a_copy_in_the_database(self):
        name = default_storage.save("covers/a.png", ContentFile(_png_bytes()))
        row = StoredMediaFile.objects.get(name=name)
        self.assertEqual(bytes(row.data), _png_bytes())
        self.assertEqual(row.size, len(_png_bytes()))
        self.assertTrue(self.on_disk(name))

    def test_open_after_wipe_writes_the_file_back(self):
        name = default_storage.save("covers/a.png", ContentFile(_png_bytes()))
        self.wipe_disk()
        self.assertTrue(default_storage.exists(name))
        with default_storage.open(name) as fh:
            self.assertEqual(fh.read(), _png_bytes())
        self.assertTrue(self.on_disk(name))
        self.assertEqual(default_storage.size(name), len(_png_bytes()))

    def test_name_held_only_in_database_is_not_reused(self):
        first = default_storage.save("covers/a.png", ContentFile(_png_bytes()))
        self.wipe_disk()
        second = default_storage.save("covers/a.png", ContentFile(_png_bytes((1, 2, 3))))
        self.assertNotEqual(first, second)
        self.assertEqual(StoredMediaFile.objects.count(), 2)

    def test_delete_removes_both_copies(self):
        name = default_storage.save("covers/a.png", ContentFile(_png_bytes()))
        default_storage.delete(name)
        self.assertFalse(self.on_disk(name))
        self.assertFalse(StoredMediaFile.objects.filter(name=name).exists())
        self.assertFalse(default_storage.exists(name))

    def test_failed_database_write_fails_the_save_and_leaves_no_file(self):
        with mock.patch.object(
            StoredMediaFile.objects, "update_or_create", side_effect=RuntimeError("db down")
        ):
            with self.assertRaises(RuntimeError):
                default_storage.save("covers/a.png", ContentFile(_png_bytes()))
        self.assertFalse(self.on_disk("covers/a.png"))

    def test_restore_refuses_paths_outside_media_root(self):
        self.assertFalse(default_storage.restore_to_disk("../outside.png"))
        self.assertFalse(default_storage.restore_to_disk("covers/never-saved.png"))


class BookCoversSurviveWipeTests(_DbMedia, TestCase):
    def setUp(self):
        super().setUp()
        author = Author.objects.create(name="A. Writer")
        self.book = Book.objects.create(
            title="Kept", author=author, price="5.00", is_published=True, published="2024-01-01"
        )
        self.book.cover_image.save("kept.png", ContentFile(_png_bytes()))  # also builds the thumb
        self.book.refresh_from_db()

    def test_admin_upload_stores_cover_and_thumbnail(self):
        self.assertTrue(self.book.cover_thumb)
        names = set(StoredMediaFile.objects.values_list("name", flat=True))
        self.assertIn(self.book.cover_image.name, names)
        self.assertIn(self.book.cover_thumb.name, names)

    def test_cover_and_thumbnail_survive_a_wipe(self):
        self.wipe_disk()
        self.book.refresh_from_db()
        self.assertFalse(file_missing(self.book.cover_image))
        self.assertFalse(file_missing(self.book.cover_thumb))
        out = io.StringIO()
        call_command("backfill_cover_thumbs", stdout=out)
        self.assertIn("Thumbnails built: 0, failed: 0, skipped (cover file missing): 0", out.getvalue())

    def test_rebuilding_the_thumbnail_replaces_the_stored_copy(self):
        old_thumb = self.book.cover_thumb.name
        self.book._make_cover_thumb()
        self.book.refresh_from_db()
        self.assertEqual(
            StoredMediaFile.objects.filter(name__startswith="covers/thumbs/").count(), 1
        )
        self.assertEqual(self.book.cover_thumb.name, old_thumb)

    @override_settings(DEBUG=False, WHITENOISE_AUTOREFRESH=False)
    def test_browser_request_after_wipe_is_served_from_the_database(self):
        self.wipe_disk()
        mw = MediaWhiteNoiseMiddleware(lambda request: HttpResponse("fell through", status=404))
        for name in (self.book.cover_image.name, self.book.cover_thumb.name):
            response = mw(RequestFactory().get(f"/media/{name}"))
            self.assertEqual(response.status_code, 200, name)
            self.assertTrue(self.on_disk(name))

    @override_settings(DEBUG=False, WHITENOISE_AUTOREFRESH=False)
    def test_unknown_file_still_falls_through(self):
        mw = MediaWhiteNoiseMiddleware(lambda request: HttpResponse("fell through", status=404))
        self.assertEqual(mw(RequestFactory().get("/media/covers/nope.png")).content, b"fell through")


class MediaToDbCommandTests(_DbMedia, TestCase):
    def _write(self, rel, data):
        path = os.path.join(self.media, *rel.split("/"))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as fh:
            fh.write(data)

    def test_copies_disk_files_the_database_lacks(self):
        self._write("covers/old.png", _png_bytes())
        self._write("covers/.restore-tmp", b"partial")
        out = io.StringIO()
        call_command("media_to_db", "--dry-run", stdout=out)
        self.assertIn("Would store: 1 new", out.getvalue())
        self.assertFalse(StoredMediaFile.objects.exists())

        call_command("media_to_db", stdout=io.StringIO())
        self.assertEqual(
            list(StoredMediaFile.objects.values_list("name", flat=True)), ["covers/old.png"]
        )

        out = io.StringIO()
        call_command("media_to_db", stdout=out)
        self.assertIn("already stored: 1", out.getvalue())

    def test_overwrite_replaces_stored_copy(self):
        self._write("covers/old.png", _png_bytes())
        call_command("media_to_db", stdout=io.StringIO())
        self._write("covers/old.png", _png_bytes((9, 9, 9)))
        call_command("media_to_db", "--overwrite", stdout=io.StringIO())
        row = StoredMediaFile.objects.get(name="covers/old.png")
        self.assertEqual(bytes(row.data), _png_bytes((9, 9, 9)))
