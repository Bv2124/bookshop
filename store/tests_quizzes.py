"""Quiz + "further learning": who can take a quiz, grading, and the book page extras."""
from rest_framework import status

from .models import Book, BookLink, Payment, Purchase, Quiz, QuizAttempt, QuizChoice, QuizQuestion
from .tests import BaseAPITest


def make_quiz(book, questions=2, pass_percent=70):
    quiz = Quiz.objects.create(book=book, title="Check yourself", pass_percent=pass_percent)
    made = []
    for i in range(questions):
        q = QuizQuestion.objects.create(quiz=quiz, text=f"Q{i}?", explanation=f"Because {i}", position=i)
        right = QuizChoice.objects.create(question=q, text="right", is_correct=True, position=0)
        wrong = QuizChoice.objects.create(question=q, text="wrong", is_correct=False, position=1)
        made.append((q, right, wrong))
    return quiz, made


class QuizTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        self.quiz, self.qs = make_quiz(self.book)
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.url = f"/api/books/{self.book.id}/quiz/"
        self.submit = f"/api/books/{self.book.id}/quiz/submit/"

    def answers(self, *picks):
        return {str(q.id): (right if pick else wrong).id for (q, right, wrong), pick in zip(self.qs, picks)}

    def test_owner_gets_questions_without_the_answers(self):
        self.auth(self.alice)
        r = self.client.get(self.url)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["question_count"], 2)
        self.assertEqual(r.data["best_percent"], None)
        self.assertNotIn("is_correct", str(r.data))
        self.assertNotIn("explanation", str(r.data))

    def test_non_owner_and_anonymous_are_refused(self):
        self.auth(self.bob)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self.client.post(self.submit, {"answers": {}}, format="json").status_code, 403)
        self.logout()
        self.assertIn(self.client.get(self.url).status_code, (401, 403))

    def test_staff_can_preview(self):
        self.auth(self.staff)
        self.assertEqual(self.client.get(self.url).status_code, 200)

    def test_book_without_quiz_is_404(self):
        Purchase.objects.create(user=self.alice, book=self.video_book, price_paid="3.99")
        self.auth(self.alice)
        self.assertEqual(self.client.get(f"/api/books/{self.video_book.id}/quiz/").status_code, 404)

    def test_grading_pass_and_fail_and_best_score(self):
        self.auth(self.alice)
        bad = self.client.post(self.submit, {"answers": self.answers(True, False)}, format="json")
        self.assertEqual((bad.data["score"], bad.data["total"], bad.data["percent"]), (1, 2, 50))
        self.assertFalse(bad.data["passed"])
        self.assertEqual([r["correct"] for r in bad.data["results"]], [True, False])
        self.assertEqual(bad.data["results"][1]["explanation"], "Because 1")
        good = self.client.post(self.submit, {"answers": self.answers(True, True)}, format="json")
        self.assertTrue(good.data["passed"])
        self.assertEqual(good.data["best_percent"], 100)
        worse = self.client.post(self.submit, {"answers": self.answers(False, False)}, format="json")
        self.assertEqual(worse.data["best_percent"], 100)  # best survives a bad retake
        info = self.client.get(self.url).data
        self.assertEqual((info["attempts"], info["best_percent"], info["passed"]), (3, 100, True))
        self.assertEqual(QuizAttempt.objects.filter(user=self.alice).count(), 3)

    def test_unanswered_counts_wrong_and_empty_is_zero(self):
        self.auth(self.alice)
        r = self.client.post(self.submit, {"answers": {}}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["percent"], 0)
        self.assertIsNone(r.data["results"][0]["chosen_choice_id"])

    def test_rejects_foreign_or_malformed_answers(self):
        self.auth(self.alice)
        other_quiz, other = make_quiz(self.video_book, questions=1)
        (q0, r0, w0) = self.qs[0]
        foreign_choice = other[0][1].id
        for body in (
            {"answers": {str(q0.id): foreign_choice}},          # choice from another question
            {"answers": {str(other[0][0].id): foreign_choice}},  # question from another quiz
            {"answers": {"abc": 1}},
            {"answers": [1, 2]},
            {},
        ):
            r = self.client.post(self.submit, body, format="json")
            self.assertEqual(r.status_code, 400, body)
        self.assertEqual(QuizAttempt.objects.count(), 0)

    def test_broken_questions_are_skipped(self):
        broken = QuizQuestion.objects.create(quiz=self.quiz, text="half typed", position=9)
        QuizChoice.objects.create(question=broken, text="only one", is_correct=True)
        self.auth(self.alice)
        self.assertEqual(self.client.get(self.url).data["question_count"], 2)

    def test_publisher_can_take_the_quiz_on_their_own_book(self):
        from .models import Publisher

        pub = Publisher.objects.create(user=self.bob, display_name="Bob Books", status="approved")
        Book.objects.filter(pk=self.book.pk).update(publisher=pub)
        self.auth(self.bob)
        self.assertEqual(self.client.get(self.url).status_code, 200)


class FurtherLearningTests(BaseAPITest):
    def test_detail_exposes_quiz_flag_related_books_and_links(self):
        make_quiz(self.book)
        self.book.related_books.add(self.video_book, self.draft)  # draft must stay hidden
        BookLink.objects.create(book=self.book, title="Read more", url="https://example.com/a", kind="article", position=1)
        BookLink.objects.create(book=self.book, title="Watch", url="https://example.com/v", kind="video", position=0)
        r = self.client.get(f"/api/books/{self.book.id}/")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data["has_quiz"])
        self.assertEqual([b["title"] for b in r.data["related_books"]], ["Video Title"])
        self.assertEqual([l["title"] for l in r.data["links"]], ["Watch", "Read more"])
        self.assertEqual(r.data["links"][0]["kind"], "video")

    def test_book_without_extras_has_empty_values(self):
        r = self.client.get(f"/api/books/{self.video_book.id}/")
        self.assertFalse(r.data["has_quiz"])
        self.assertEqual(r.data["related_books"], [])
        self.assertEqual(r.data["links"], [])

    def test_quiz_with_no_playable_question_is_not_advertised(self):
        quiz = Quiz.objects.create(book=self.book)
        QuizQuestion.objects.create(quiz=quiz, text="no choices")
        self.assertFalse(self.client.get(f"/api/books/{self.book.id}/").data["has_quiz"])
