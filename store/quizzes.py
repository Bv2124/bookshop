"""Quiz rules: what a reader may see, and how a submission is graded.

The questions endpoint never reveals which choice is correct; that only comes back
in the result of a submission (with the explanation), and every submission is kept
as a ``QuizAttempt`` so the reader's best score survives retakes.
"""
from __future__ import annotations

from django.db.models import Max

from .models import Quiz, QuizAttempt


class QuizInputError(Exception):
    """Malformed submission; the view turns it into a 400."""


def playable_questions(quiz: Quiz) -> list:
    """Questions that can actually be answered: 2+ choices, exactly one correct.
    (A half-typed question in the admin must not break the reader's quiz.)"""
    out = []
    for q in quiz.questions.prefetch_related("choices"):
        choices = list(q.choices.all())
        if len(choices) >= 2 and sum(c.is_correct for c in choices) == 1:
            q.playable_choices = choices
            out.append(q)
    return out


def has_playable_question(quiz: Quiz) -> bool:
    """Cheap ``bool(playable_questions(quiz))`` that reads ``questions`` /
    ``choices`` through ``.all()`` so it uses a prefetch when the caller set one
    up (the book detail view does) instead of querying again."""
    for q in quiz.questions.all():
        choices = list(q.choices.all())
        if len(choices) >= 2 and sum(c.is_correct for c in choices) == 1:
            return True
    return False


def get_quiz(book) -> Quiz | None:
    try:
        return book.quiz
    except Quiz.DoesNotExist:
        return None


def _stats(user, quiz: Quiz) -> dict:
    attempts = QuizAttempt.objects.filter(user=user, quiz=quiz)
    agg = attempts.aggregate(best=Max("percent"))
    best = agg["best"]
    return {
        "attempts": attempts.count(),
        "best_percent": best,
        "passed": attempts.filter(passed=True).exists(),
    }


def quiz_payload(user, quiz: Quiz, questions: list) -> dict:
    return {
        "id": quiz.id,
        "title": quiz.title or f"Quiz: {quiz.book.title}",
        "description": quiz.description,
        "pass_percent": quiz.pass_percent,
        "question_count": len(questions),
        **_stats(user, quiz),
        "questions": [
            {
                "id": q.id,
                "text": q.text,
                "position": q.position,
                "choices": [{"id": c.id, "text": c.text} for c in q.playable_choices],
            }
            for q in questions
        ],
    }


def grade(user, quiz: Quiz, questions: list, answers) -> dict:
    if not isinstance(answers, dict):
        raise QuizInputError("Send your answers as an object of question id -> choice id.")
    by_id = {q.id: q for q in questions}
    chosen: dict[int, int] = {}
    for raw_q, raw_c in answers.items():
        try:
            qid, cid = int(raw_q), int(raw_c)
        except (TypeError, ValueError):
            raise QuizInputError("Question and choice ids must be numbers.")
        question = by_id.get(qid)
        if question is None:
            raise QuizInputError("An answer refers to a question that isn't in this quiz.")
        if cid not in {c.id for c in question.playable_choices}:
            raise QuizInputError("An answer picks a choice that doesn't belong to its question.")
        chosen[qid] = cid

    results, score = [], 0
    for q in questions:
        correct = next(c for c in q.playable_choices if c.is_correct)
        picked = chosen.get(q.id)
        ok = picked == correct.id
        score += ok
        results.append(
            {
                "question_id": q.id,
                "chosen_choice_id": picked,
                "correct_choice_id": correct.id,
                "correct": ok,
                "explanation": q.explanation,
            }
        )
    total = len(questions)
    percent = round(100 * score / total) if total else 0
    attempt = QuizAttempt.objects.create(
        user=user, quiz=quiz, score=score, total=total, percent=percent,
        passed=percent >= quiz.pass_percent,
    )
    best = QuizAttempt.objects.filter(user=user, quiz=quiz).aggregate(b=Max("percent"))["b"]
    from .certificates import award_certificate

    certificate = award_certificate(user, quiz, attempt)
    return {
        "attempt_id": attempt.id,
        "score": score,
        "total": total,
        "percent": percent,
        "passed": attempt.passed,
        "pass_percent": quiz.pass_percent,
        "best_percent": best,
        # Set once they have passed (this attempt or an earlier one), else null.
        "certificate_code": certificate.code if certificate else None,
        "results": results,
    }


# ---------------------------------------------------------------------------
# Chapter checkpoints: one or two practice questions at the end of a chapter.
# They never create a QuizAttempt (the graded quiz and its certificate are
# separate) - it's retrieval practice, not a test.
# ---------------------------------------------------------------------------

CHECKPOINT_SIZE = 2


def checkpoint_questions(quiz: Quiz, chapter_id: int) -> list:
    return [q for q in playable_questions(quiz) if q.chapter_id == chapter_id][:CHECKPOINT_SIZE]


def checkpoint_payload(questions: list) -> dict:
    return {
        "questions": [
            {
                "id": q.id,
                "text": q.text,
                "choices": [{"id": c.id, "text": c.text} for c in q.playable_choices],
            }
            for q in questions
        ]
    }


def check_answer(quiz: Quiz, question_id, choice_id) -> dict:
    """Mark one practice answer: right or wrong, the right choice, why."""
    try:
        qid, cid = int(question_id), int(choice_id)
    except (TypeError, ValueError):
        raise QuizInputError("Question and choice ids must be numbers.")
    question = next((q for q in playable_questions(quiz) if q.id == qid), None)
    if question is None:
        raise QuizInputError("That question isn't part of this book's quiz.")
    if cid not in {c.id for c in question.playable_choices}:
        raise QuizInputError("That choice doesn't belong to the question.")
    correct = next(c for c in question.playable_choices if c.is_correct)
    return {
        "question_id": qid,
        "correct": cid == correct.id,
        "correct_choice_id": correct.id,
        "explanation": question.explanation,
    }
