"""Quiz certificates: awarded the first time a reader passes a book's quiz."""
from __future__ import annotations

import secrets

from django.db import IntegrityError, transaction

from .models import Certificate


def new_certificate_code() -> str:
    for _ in range(10):
        code = secrets.token_urlsafe(8)
        if not Certificate.objects.filter(code=code).exists():
            return code
    return secrets.token_urlsafe(12)


def award_certificate(user, quiz, attempt) -> Certificate | None:
    """Create the user's certificate for this book the first time they pass its
    quiz; later passes (or a fail) leave it alone. Returns the certificate they
    hold, if any."""
    existing = Certificate.objects.filter(user=user, book_id=quiz.book_id).first()
    if existing or not attempt.passed:
        return existing
    try:
        with transaction.atomic():
            return Certificate.objects.create(
                code=new_certificate_code(),
                user=user,
                book_id=quiz.book_id,
                attempt=attempt,
                score=attempt.percent,
            )
    except IntegrityError:  # two submissions raced: keep the first
        return Certificate.objects.filter(user=user, book_id=quiz.book_id).first()
