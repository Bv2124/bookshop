"""export_catalogue / import_catalogue: the demo catalogue travels between
databases by natural key, with its files, without staff or real people."""
import io
import json
import os
import shutil
import tempfile
from datetime import date
from decimal import Decimal
from pathlib import Path

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.test import TestCase, override_settings
from PIL import Image

from store.catalogue_bundle import export_bundle, import_bundle
from store.models import (
    Author, Book, Bookmark, Category, Collection, CollectionItem, Payment, Review,
)

User = get_user_model()

DISK_STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedStaticFilesStorage"},
}


def _png():
    buf = io.BytesIO()
    Image.new("RGB", (60, 80), (20, 120, 90)).save(buf, "PNG")
    return buf.getvalue()


@override_settings(STORAGES=DISK_STORAGES)
class CatalogueBundleTests(TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.bundle = self.tmp / "bundle"
        self._override = override_settings(
            MEDIA_ROOT=str(self.tmp / "media"), PROTECTED_MEDIA_ROOT=str(self.tmp / "protected")
        )
        self._override.enable()

        self.demo = User.objects.create_user("demo_reader", "demo_reader@example.com", "pw-demo-1")
        self.staff = User.objects.create_user("demo_admin", "demo_admin@example.com", "pw", is_staff=True)
        self.real = User.objects.create_user("realperson", "someone@gmail.com", "pw")

        parent = Category.objects.create(name="Fiction")
        child = Category.objects.create(name="Gothic", parent=parent)
        author = Author.objects.create(name="Mary Shelley")
        self.book = Book(title="Frankenstein", price=Decimal("199.00"), published=date(1818, 1, 1),
                         author=author, category=child)
        self.book.cover_image.save("real-cover_1.png", ContentFile(_png()), save=False)
        self.book.pdf_file.save("frank.pdf", ContentFile(b"%PDF-1.4 demo"), save=False)
        self.book.save()
        col = Collection.objects.create(title="Gothic Classics")
        CollectionItem.objects.create(collection=col, book=self.book, position=0)
        Review.objects.create(user=self.demo, book=self.book, rating=5, comment="Great")
        Review.objects.create(user=self.real, book=self.book, rating=1, comment="private")
        Payment.objects.create(user=self.demo, kind="book", book=self.book, amount=Decimal("199.00"),
                               gateway="dev", gateway_order_id="dev_1", status="paid")
        Bookmark.objects.create(user=self.demo, book=self.book, page=8, label="Here")

    def tearDown(self):
        self._override.disable()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _rows(self, label):
        data = json.loads((self.bundle / "catalogue.json").read_text(encoding="utf-8"))
        return next(b["rows"] for b in data["models"] if b["model"] == label)

    def test_export_ships_demo_data_and_files_but_no_staff_real_people_or_passwords(self):
        export_bundle(self.bundle, log=lambda *_: None)
        users = self._rows("auth.User")
        self.assertEqual([u["username"] for u in users], ["demo_reader"])
        self.assertNotIn("password", users[0])
        self.assertEqual([r["comment"] for r in self._rows("store.Review")], ["Great"])
        self.assertEqual(self._rows("store.Book")[0]["category"], ["gothic"])
        self.assertTrue((self.bundle / "media" / self.book.cover_image.name).is_file())
        self.assertTrue((self.bundle / "protected" / self.book.pdf_file.name).is_file())
        self.assertFalse((self.bundle / "media" / self.book.pdf_file.name).exists())

    def test_import_is_idempotent(self):
        export_bundle(self.bundle, log=lambda *_: None)
        stats = import_bundle(self.bundle, log=lambda *_: None)
        self.assertTrue(all(created == 0 for created, _ in stats.values()), stats)
        self.assertEqual(Bookmark.objects.count(), 1)

    def test_import_rebuilds_a_fresh_database_and_a_wiped_disk(self):
        export_bundle(self.bundle, log=lambda *_: None)
        # A different database: nothing of the catalogue, a wiped disk.
        Payment.objects.all().delete()
        Book.objects.all().delete()
        Author.objects.all().delete()
        Category.objects.all().delete()
        Collection.objects.all().delete()
        self.demo.delete()
        shutil.rmtree(self.tmp / "media")
        shutil.rmtree(self.tmp / "protected")

        import_bundle(self.bundle, log=lambda *_: None)

        book = Book.objects.get(title="Frankenstein")
        self.assertEqual(book.category.parent.name, "Fiction")
        self.assertTrue(book.cover_image.storage.exists(book.cover_image.name))
        self.assertTrue(book.cover_thumb and book.cover_thumb.storage.exists(book.cover_thumb.name))
        with book.pdf_file.open("rb") as fh:
            self.assertEqual(fh.read(), b"%PDF-1.4 demo")
        self.assertEqual(list(Collection.objects.get(title="Gothic Classics").books.all()), [book])
        demo = User.objects.get(username="demo_reader")
        self.assertFalse(demo.has_usable_password())
        self.assertEqual(Review.objects.get(user=demo).comment, "Great")
        self.assertTrue(Payment.objects.filter(gateway_order_id="dev_1", user=demo).exists())
        self.assertEqual(Bookmark.objects.get(user=demo).page, 8)
        # Real people and staff are never touched.
        self.assertTrue(User.objects.get(username="demo_admin").is_staff)

    def test_demo_password_and_hiding_placeholders(self):
        export_bundle(self.bundle, log=lambda *_: None)
        placeholder = Book.objects.create(title="Dune", price=1, published=date(2020, 1, 1),
                                          author=Author.objects.create(name="X"))
        manual = Book.objects.create(title="Admin's own book", price=1, published=date(2020, 1, 1),
                                     author=placeholder.author)
        import_bundle(self.bundle, log=lambda *_: None, hide_placeholders=True,
                      demo_password="show-me-2026")
        placeholder.refresh_from_db()
        manual.refresh_from_db()
        self.assertFalse(placeholder.is_published)
        self.assertTrue(manual.is_published)
        self.assertTrue(User.objects.get(username="demo_reader").check_password("show-me-2026"))
        self.assertTrue(User.objects.get(username="realperson").check_password("pw"))
