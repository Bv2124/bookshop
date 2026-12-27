"""Short-lived, scoped tickets for protected-media URLs (audit H3).

Why this exists
---------------
HTML ``<audio>``/``<video>`` elements and the PDF.js worker fetch their source
URL directly and can't attach an ``Authorization`` header. The original design
therefore put the user's *account token* in the query string
(``?token=<30-day credential>``). Any place that records URLs — the Next.js
proxy log, Django's access log, browser history, an intermediary — captured a
full-account credential valid for a month.

A ticket fixes the blast radius instead of the plumbing. It is:

* **scoped** — signed over ``(user_id, book_id, kind)``, so it unlocks exactly
  one medium of one book and nothing else;
* **short-lived** — ``MEDIA_TICKET_TTL_SECONDS`` (default 5 minutes), long
  enough to start a stream, useless by the time a log is read;
* **stateless** — an HMAC over ``SECRET_KEY`` via :mod:`django.core.signing`, so
  there's no table to grow or clean up.

Rotating ``DJANGO_SECRET_KEY`` invalidates every outstanding ticket, which is
the desired behaviour.

Note on long streams: a ticket only needs to be valid when the request *starts*.
Range requests for a two-hour audiobook each carry the same ticket, so the
client refreshes it via ``/api/books/{id}/media-ticket/`` when it expires — see
``frontend/lib/api.ts``.
"""
from __future__ import annotations

from django.conf import settings
from django.core import signing

# Namespace the signature so a ticket can never be replayed against another
# signing context that happens to share SECRET_KEY.
_SALT = "store.media-ticket.v1"

VALID_KINDS = ("pdf", "audio", "video", "captions")


def ttl_seconds() -> int:
    return int(getattr(settings, "MEDIA_TICKET_TTL_SECONDS", 300))


def make_media_ticket(user, book_id: int, kind: str) -> str:
    """Sign a ticket granting ``user`` access to one medium of one book."""
    if kind not in VALID_KINDS:
        raise ValueError(f"Unknown media kind {kind!r}.")
    return signing.dumps(
        {"user_id": user.pk, "book_id": int(book_id), "kind": kind},
        salt=_SALT,
        compress=True,
    )


def read_media_ticket(raw: str) -> dict | None:
    """Verify a ticket and return its claim, or ``None`` if it is invalid,
    tampered with, or older than :func:`ttl_seconds`.

    Never raises — callers treat ``None`` as "not authenticated".
    """
    if not raw:
        return None
    try:
        claim = signing.loads(raw, salt=_SALT, max_age=ttl_seconds())
    except signing.BadSignature:
        return None
    if not isinstance(claim, dict):
        return None
    try:
        user_id = int(claim["user_id"])
        book_id = int(claim["book_id"])
        kind = str(claim["kind"])
    except (KeyError, TypeError, ValueError):
        return None
    if kind not in VALID_KINDS:
        return None
    return {"user_id": user_id, "book_id": book_id, "kind": kind}
