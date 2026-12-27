"""A book added without a cover photo gets one straight away.

The uploaded photo wins; with none, a real work gets its bundled published cover
and anything else gets the generated cover. Either way the list thumbnail exists.
"""
import io

from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

from store import covers
from store.models import Book, Publisher
from store.tests import BaseAPITest


def _png(color=(10, 200, 30)):
    buf = io.BytesIO()
    Image.new("RGB", (60, 80), color).save(buf, "PNG")
    return buf.getvalue()


def _read(field):
    with field.storage.open(field.name, "rb") as fh:
        return fh.read()


class AdminAddBookCoverTests(BaseAPITest):
    def _create(self, title, **extra):
        self.auth(self.staff)
        r = self.client.post("/api/books/", {
            "title": title, "price": "5.00", "published": "2024-01-01",
            "author": self.author.id, **extra,
        }, format="multipart")
        self.assertEqual(r.status_code, 201, r.data)
        return Book.objects.get(pk=r.data["id"])

    def test_no_photo_gets_generated_cover_and_thumb(self):
        book = self._create("A Brand New Story")
        self.assertTrue(book.cover_image)
        self.assertTrue(book.cover_thumb)
        Image.open(io.BytesIO(_read(book.cover_image))).verify()

    def test_no_photo_on_a_real_work_gets_its_published_cover(self):
        book = self._create("Frankenstein")
        self.assertEqual(_read(book.cover_image), covers.real_cover_bytes("Frankenstein"))

    def test_uploaded_photo_is_kept(self):
        photo = _png()
        book = self._create("Frankenstein", cover_image=SimpleUploadedFile(
            "mine.png", photo, content_type="image/png"))
        self.assertEqual(_read(book.cover_image), photo)


class PublisherAddBookCoverTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        Publisher.objects.create(user=self.bob, display_name="Pub Co", status="approved")
        self.auth(self.bob)

    def test_no_photo_gets_a_cover(self):
        r = self.client.post("/api/publisher/books/", {
            "title": "My Book", "author_name": "Me", "price": "5.00",
        }, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        book = Book.objects.get(pk=r.data["id"])
        self.assertTrue(book.cover_image)
        self.assertTrue(book.cover_thumb)
