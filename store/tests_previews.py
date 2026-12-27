"""Free 30-second audio/video previews (store/previews.py, BookPreviewView)."""
import io
import struct

from django.core.files.base import ContentFile

from . import previews
from .tests_features import FeatureBase


def box(kind: bytes, payload: bytes) -> bytes:
    return struct.pack(">I4s", 8 + len(payload), kind) + payload


def mp4(fast_start: bool, media: int = 200_000, index: int = 500) -> bytes:
    """A minimal MP4-shaped file: ftyp, then moov/mdat in the order asked."""
    ftyp = box(b"ftyp", b"isom\0\0\0\0isomiso2")
    moov = box(b"moov", b"\0" * index)
    mdat = box(b"mdat", b"\x11" * media)
    return ftyp + (moov + mdat if fast_start else mdat + moov)


MP3 = b"ID3" + b"\xff\xfb" * 100_000  # 200 KB of "frames"


class PreviewMathTests(FeatureBase):
    def test_preview_seconds(self):
        self.assertEqual(previews.preview_seconds(None), 30)
        self.assertEqual(previews.preview_seconds(600), 30)
        self.assertEqual(previews.preview_seconds(40), 10)  # 25% of a short title
        self.assertEqual(previews.preview_seconds(8), 0)  # too short to be worth it

    def test_prefix_is_never_the_whole_file(self):
        self.assertEqual(previews.prefix_length(1000, 300, 30), 115)  # 10% + margin
        self.assertLess(previews.prefix_length(1000, 10, 30), 1000)
        self.assertEqual(previews.prefix_length(1000, 120, 0), 0)
        self.assertLessEqual(previews.prefix_length(10**9, 100, 30), previews.MAX_BYTES)
        # The MP4 index (head) always goes out whole.
        self.assertGreater(previews.prefix_length(10_000, 600, 30, head=4000), 4000)

    def test_mp4_media_offset(self):
        fast = mp4(True)
        offset = previews.mp4_media_offset(io.BytesIO(fast))
        self.assertEqual(fast[offset - 4 : offset], b"mdat")
        self.assertIsNone(previews.mp4_media_offset(io.BytesIO(mp4(False))))
        self.assertIsNone(previews.mp4_media_offset(io.BytesIO(b"garbage")))

    def test_large_index_is_found(self):
        # A long film's moov index can be hundreds of KB (Big Buck Bunny: ~340 KB).
        big = mp4(True, index=400_000)
        offset = previews.mp4_media_offset(io.BytesIO(big))
        self.assertEqual(big[offset - 4 : offset], b"mdat")


class PreviewEndpointTests(FeatureBase):
    def make_audio_book(self, duration=600, **kw):
        book = self.make_book("Listenable", audio_duration=duration, **kw)
        book.audio_file.save("a.mp3", ContentFile(MP3), save=True)
        return book

    def make_video_book(self, fast_start=True, duration=600, name="v.mp4"):
        book = self.make_book("Watchable", video_duration=duration)
        book.video_file.save(name, ContentFile(mp4(fast_start)), save=True)
        return book

    def get(self, book, kind, **headers):
        return self.client.get(f"/api/books/{book.id}/preview/{kind}/", **headers)

    def test_anonymous_gets_a_short_audio_prefix(self):
        book = self.make_audio_book()
        r = self.get(book, "audio")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "audio/mpeg")
        self.assertEqual(r["Accept-Ranges"], "bytes")
        self.assertTrue(r.content.startswith(b"ID3"))
        self.assertLess(len(r.content), len(MP3) * 0.2)
        self.assertEqual(r.content, MP3[: len(r.content)])

    def test_range_requests_get_206(self):
        book = self.make_audio_book()
        full = self.get(book, "audio").content
        r = self.get(book, "audio", HTTP_RANGE="bytes=0-1")
        self.assertEqual(r.status_code, 206)
        self.assertEqual(r.content, full[:2])
        self.assertEqual(r["Content-Range"], f"bytes 0-1/{len(full)}")
        tail = self.get(book, "audio", HTTP_RANGE="bytes=-10")
        self.assertEqual(tail.content, full[-10:])
        self.assertEqual(self.get(book, "audio", HTTP_RANGE=f"bytes={len(full)}-").status_code, 416)

    def test_fast_start_video_has_a_preview_and_the_rest_do_not(self):
        fast = self.make_video_book(fast_start=True)
        r = self.get(fast, "video")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "video/mp4")
        self.assertIn(b"moov", r.content)
        self.assertLess(len(r.content), fast.video_file.size)

        slow = self.make_video_book(fast_start=False)
        self.assertEqual(self.get(slow, "video").status_code, 404)

    def test_missing_unsupported_unpublished_and_too_short_are_404(self):
        self.assertEqual(self.get(self.make_book("Nothing"), "audio").status_code, 404)
        self.assertEqual(self.get(self.make_audio_book(), "pdf").status_code, 404)
        self.assertEqual(self.get(self.make_audio_book(is_published=False), "audio").status_code, 404)
        self.assertEqual(self.get(self.make_audio_book(duration=6), "audio").status_code, 404)
        m4a = self.make_book("M4A", audio_duration=600)
        m4a.audio_file.save("a.m4a", ContentFile(b"\0" * 5000), save=True)
        self.assertEqual(self.get(m4a, "audio").status_code, 404)

    def test_list_says_which_previews_exist(self):
        audio = self.make_audio_book()
        fast = self.make_video_book(fast_start=True)
        slow = self.make_video_book(fast_start=False)
        rows = {b["id"]: b for b in self.client.get("/api/books/?page_size=50").data["results"]}
        self.assertEqual(rows[audio.id]["preview_media"], ["audio"])
        self.assertEqual(rows[fast.id]["preview_media"], ["video"])
        self.assertEqual(rows[slow.id]["preview_media"], [])
