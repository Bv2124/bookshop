"""The learning flow: chapters, moment bookmarks/notes, chapter checkpoints, the
daily goal, captions, completion analytics and format-aware reminder emails."""
import io
from datetime import timedelta

from django.core.files.base import ContentFile
from django.utils import timezone

from . import activity, analytics, engagement
from .models import (
    AnalyticsEvent,
    Annotation,
    BookChapter,
    Bookmark,
    Purchase,
    ReadingActivity,
    ReadingProgress,
)
from .tests import BaseAPITest
from .tests_quizzes import make_quiz

VTT = b"WEBVTT\n\n00:00.000 --> 00:02.000\nHello\n"


class ChapterTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")

    def test_detail_lists_chapters_in_order_for_anyone(self):
        BookChapter.objects.create(book=self.book, title="Two", position=1, page=9, audio_start=60)
        BookChapter.objects.create(book=self.book, title="One", position=0, page=1, audio_start=0)
        r = self.client.get(f"/api/books/{self.book.id}/")
        self.assertEqual([c["title"] for c in r.data["chapters"]], ["One", "Two"])
        self.assertEqual(r.data["chapters"][1]["audio_start"], 60)
        self.assertFalse(r.data["has_captions"])

    def test_staff_replaces_chapters_and_keeps_rows_by_position(self):
        first = BookChapter.objects.create(book=self.book, title="Old", position=0, page=1)
        BookChapter.objects.create(book=self.book, title="Gone", position=1, page=5)
        self.auth(self.staff)
        r = self.client.patch(
            f"/api/books/{self.book.id}/",
            {"chapters": [{"title": "Renamed", "page": 2, "audio_start": 0}, {"title": "New", "video_start": 12.5}]},
            format="json",
        )
        self.assertEqual(r.status_code, 200, r.data)
        rows = list(self.book.chapters.order_by("position"))
        self.assertEqual([c.title for c in rows], ["Renamed", "New"])
        self.assertEqual(rows[0].pk, first.pk)  # a question tagged to chapter 1 stays put
        self.assertEqual(rows[1].video_start, 12.5)

    def test_chapters_accept_a_json_string_in_multipart_and_reject_junk(self):
        self.auth(self.staff)
        ok = self.client.patch(
            f"/api/books/{self.book.id}/", {"chapters": '[{"title": "A", "page": 1}]'}, format="multipart"
        )
        self.assertEqual(ok.status_code, 200, ok.data)
        self.assertEqual(self.book.chapters.count(), 1)
        for bad in ('{"title": "x"}', "not json", '[{"page": 1}]', '[{"title": "x", "page": 0}]'):
            r = self.client.patch(f"/api/books/{self.book.id}/", {"chapters": bad}, format="multipart")
            self.assertEqual(r.status_code, 400, bad)

    def test_readers_cannot_edit_chapters(self):
        self.auth(self.alice)
        r = self.client.patch(f"/api/books/{self.book.id}/", {"chapters": []}, format="json")
        self.assertIn(r.status_code, (403, 405))


class MomentTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)

    def test_audio_bookmark_and_note_need_a_time(self):
        r = self.client.post("/api/bookmarks/", {"book": self.book.id, "medium": "audio"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("position", r.data)
        r = self.client.post(
            "/api/bookmarks/", {"book": self.book.id, "medium": "audio", "position": 42.5, "label": "Tea party"},
            format="json",
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data["medium"], r.data["position"], r.data["page"]), ("audio", 42.5, 1))
        r = self.client.post(
            "/api/annotations/", {"book": self.book.id, "medium": "video", "position": 3, "note": "Look"},
            format="json",
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(Annotation.objects.get().position, 3)

    def test_pdf_items_keep_working_and_ignore_a_position(self):
        r = self.client.post("/api/bookmarks/", {"book": self.book.id, "page": 7, "position": 99}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        bm = Bookmark.objects.get()
        self.assertEqual((bm.medium, bm.page, bm.position), ("pdf", 7, None))


class CheckpointTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        self.quiz, self.qs = make_quiz(self.book, questions=3)
        self.ch1 = BookChapter.objects.create(book=self.book, title="One", position=0)
        self.ch2 = BookChapter.objects.create(book=self.book, title="Two", position=1)
        for (q, _, _), ch in zip(self.qs, (self.ch1, self.ch1, self.ch2)):
            q.chapter = ch
            q.save()
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.url = f"/api/books/{self.book.id}/checkpoint/"

    def test_owner_gets_the_chapters_questions_without_answers(self):
        self.auth(self.alice)
        r = self.client.get(self.url, {"chapter": self.ch1.id})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(r.data["questions"]), 2)
        self.assertNotIn("is_correct", str(r.data))
        self.assertEqual(len(self.client.get(self.url, {"chapter": self.ch2.id}).data["questions"]), 1)
        self.assertEqual(self.client.get(self.url).status_code, 400)

    def test_answer_is_marked_with_explanation_and_not_recorded_as_attempt(self):
        self.auth(self.alice)
        q, right, wrong = self.qs[0]
        r = self.client.post(self.url, {"question": q.id, "choice": wrong.id}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.data["correct"])
        self.assertEqual(r.data["correct_choice_id"], right.id)
        self.assertEqual(r.data["explanation"], "Because 0")
        self.assertTrue(self.client.post(self.url, {"question": q.id, "choice": right.id}, format="json").data["correct"])
        self.assertFalse(self.quiz.attempts.exists())

    def test_rejects_foreign_choice_and_non_owner(self):
        self.auth(self.alice)
        q, _, _ = self.qs[0]
        _, other_wrong = self.qs[1][1], self.qs[1][2]
        self.assertEqual(self.client.post(self.url, {"question": q.id, "choice": other_wrong.id}, format="json").status_code, 400)
        self.assertEqual(self.client.post(self.url, {"question": "x", "choice": 1}, format="json").status_code, 400)
        self.auth(self.bob)
        self.assertEqual(self.client.get(self.url, {"chapter": self.ch1.id}).status_code, 403)


class DailyGoalTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.alice)
        self.progress = f"/api/books/{self.book.id}/progress/"

    def test_active_seconds_add_up_today_and_the_format_is_remembered(self):
        self.client.put(self.progress, {"audio_position": 30, "active_seconds": 120}, format="json")
        self.client.put(self.progress, {"audio_position": 60, "active_seconds": 60}, format="json")
        r = self.client.put(self.progress, {"last_page": 4}, format="json")
        self.assertEqual(r.data["last_medium"], "read")
        self.assertNotIn("active_seconds", r.data)
        row = ReadingActivity.objects.get(user=self.alice, date=activity.today())
        self.assertEqual((row.seconds, row.events), (180, 3))
        streak = self.client.get("/api/me/streak/").data
        self.assertEqual(streak["today_seconds"], 180)
        self.assertEqual(streak["daily_goal_minutes"], 15)

    def test_listen_save_sets_listen_and_seconds_are_capped(self):
        r = self.client.put(self.progress, {"audio_position": 5}, format="json")
        self.assertEqual(r.data["last_medium"], "listen")
        self.assertEqual(self.client.put(self.progress, {"active_seconds": 5000}, format="json").status_code, 400)
        self.assertEqual(ReadingProgress.objects.get().last_medium, "listen")

    def test_goal_can_be_changed_or_switched_off(self):
        r = self.client.patch("/api/auth/me/", {"daily_goal_minutes": 30}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["daily_goal_minutes"], 30)
        self.assertEqual(self.client.get("/api/me/streak/").data["daily_goal_minutes"], 30)
        self.assertEqual(self.client.patch("/api/auth/me/", {"daily_goal_minutes": 0}, format="json").data["daily_goal_minutes"], 0)
        self.assertEqual(self.client.patch("/api/auth/me/", {"daily_goal_minutes": 999}, format="json").status_code, 400)


class CaptionsTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")

    def test_owner_streams_captions_as_vtt_with_a_ticket(self):
        self.book.video_captions.save("c.vtt", ContentFile(VTT), save=True)
        self.assertTrue(self.client.get(f"/api/books/{self.book.id}/").data["has_captions"])
        self.auth(self.alice)
        t = self.client.post(f"/api/books/{self.book.id}/media-ticket/", {"kind": "captions"}, format="json")
        self.assertEqual(t.status_code, 200, t.data)
        self.logout()
        r = self.client.get(f"/api/books/{self.book.id}/captions/", {"ticket": t.data["ticket"]})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r["Content-Type"].startswith("text/vtt"))
        self.assertEqual(b"".join(r.streaming_content), VTT)
        # A captions ticket can't open the PDF.
        self.assertIn(self.client.get(f"/api/books/{self.book.id}/file/", {"ticket": t.data["ticket"]}).status_code, (401, 403))

    def test_upload_must_be_webvtt(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        self.auth(self.staff)
        bad = SimpleUploadedFile("c.vtt", b"1\n00:00:00,000 --> 00:00:01,000\nhi\n", content_type="text/vtt")
        r = self.client.patch(f"/api/books/{self.book.id}/", {"video_captions": bad}, format="multipart")
        self.assertEqual(r.status_code, 400)
        good = SimpleUploadedFile("c.vtt", VTT, content_type="text/vtt")
        r = self.client.patch(f"/api/books/{self.book.id}/", {"video_captions": good}, format="multipart")
        self.assertEqual(r.status_code, 200, r.data)

    def test_no_captions_is_404(self):
        self.auth(self.alice)
        t = self.client.post(f"/api/books/{self.book.id}/media-ticket/", {"kind": "captions"}, format="json")
        r = self.client.get(f"/api/books/{self.book.id}/captions/", {"ticket": t.data["ticket"]})
        self.assertEqual(r.status_code, 404)


class CompletionAnalyticsTests(BaseAPITest):
    def test_learning_events_are_accepted_and_reported(self):
        for name in ("listen_start", "listen_complete", "format_switch", "checkpoint_answer"):
            self.assertIsNotNone(
                analytics.record(name=name, user=self.alice, session="s", props={"book": 1}, path="/")
            )
        analytics.record(name="listen_start", user=self.bob, session="t", props={}, path="/")
        self.assertEqual(AnalyticsEvent.objects.count(), 5)
        self.auth(self.staff)
        report = self.client.get("/api/admin/analytics/funnel/").data
        listen = next(r for r in report["completion"] if r["format"] == "listen")
        self.assertEqual((listen["started"], listen["completed"], listen["rate"]), (2, 1, 0.5))


class ContinueEmailTests(BaseAPITest):
    def make_progress(self, **kw):
        return ReadingProgress.objects.create(user=self.alice, book=self.book, percent=40, **kw)

    def test_links_into_the_format_last_used_and_says_what_is_left(self):
        self.book.audio_file.save("a.mp3", ContentFile(b"ID3" + b"\0" * 64), save=False)
        self.book.audio_duration = 1800
        self.book.page_count = 100
        self.book.save()
        listen = engagement.continue_details(self.make_progress(audio_position=600, last_medium="listen"))
        self.assertTrue(listen["url"].endswith(f"/listen/{self.book.id}"))
        self.assertEqual(listen["verb"], "Keep listening")
        self.assertIn("20 minutes of listening left", listen["left"])
        ReadingProgress.objects.all().delete()
        read = engagement.continue_details(self.make_progress(last_page=90, last_medium="read"))
        self.assertTrue(read["url"].endswith(f"/read/{self.book.id}"))
        self.assertIn("10 pages to go", read["left"])

    def test_composed_email_uses_the_details(self):
        self.book.page_count = 50
        self.book.save()
        progress = self.make_progress(last_page=10, last_medium="read")
        progress.updated_at = timezone.now() - timedelta(days=8)
        subject, text, html, _ = engagement._compose_continue(self.alice, progress)
        self.assertIn(self.book.title, subject)
        self.assertIn("40 pages to go", text)
        self.assertIn(f"/read/{self.book.id}", text)


class SeedLearningDemoTests(BaseAPITest):
    """manage.py seed_learning_demo: chapters from the PDF outline, a chapter
    quiz and a captions track for the showcase book."""

    def _pdf_with_outline(self, pages=20, chapters=((3, "Chapter I. One"), (11, "Chapter II. Two"))):
        from pypdf import PdfWriter

        w = PdfWriter()
        for _ in range(pages):
            w.add_blank_page(width=200, height=300)
        top = w.add_outline_item("The Book", 0)
        for page, title in chapters:
            w.add_outline_item(title, page - 1, parent=top)
        out = io.BytesIO()
        w.write(out)
        return out.getvalue()

    def test_seeds_chapters_quiz_and_captions_and_can_rerun(self):
        from django.core.management import call_command

        from .management.commands.seed_learning_demo import ALICE, ALICE_QUESTIONS

        self.book.title = ALICE
        self.book.page_count = 21
        self.book.audio_duration = 200
        self.book.video_duration = 40
        self.book.video_url = ""
        self.book.pdf_file.save("alice.pdf", ContentFile(self._pdf_with_outline(21)), save=False)
        self.book.video_file.save("alice.mp4", ContentFile(b"\x00" * 64), save=False)
        self.book.save()

        call_command("seed_learning_demo", stdout=io.StringIO())
        chapters = list(self.book.chapters.order_by("position"))
        self.assertEqual([(c.title, c.page) for c in chapters], [("Chapter I. One", 3), ("Chapter II. Two", 11)])
        # Spread over the audio and video by page: page 11 of 21 is halfway.
        self.assertEqual((chapters[1].audio_start, chapters[1].video_start), (100.0, 20.0))
        self.book.refresh_from_db()
        self.assertTrue(self.book.has_captions)
        self.assertIn(b"Chapter II. Two", self.book.video_captions.open("rb").read())
        quiz = self.book.quiz
        self.assertEqual(quiz.questions.count(), len(ALICE_QUESTIONS))
        # Only chapters the PDF has get tags; questions for chapters 1 and 2 are tagged.
        self.assertEqual(quiz.questions.filter(chapter=chapters[0]).count(), 2)

        # Re-running keeps the chapter rows (so quiz tags survive) and the quiz.
        call_command("seed_learning_demo", stdout=io.StringIO())
        self.assertEqual([c.pk for c in self.book.chapters.order_by("position")], [c.pk for c in chapters])
        self.assertEqual(quiz.questions.filter(chapter=chapters[0]).count(), 2)
