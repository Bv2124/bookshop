"""Engagement emails: abandoned-checkout reminders, "pick up where you left off"
nudges and a weekly new-release digest. Driven by
``manage.py send_engagement_emails`` (run it from a cron job).

Rules that apply to every kind
------------------------------
* Only verified addresses, only active users, only users with
  ``UserProfile.marketing_opt_in`` (the default, until they unsubscribe).
* At most ONE engagement email per user per ``ENGAGEMENT_EMAIL_GAP_DAYS`` (3) days -
  tracked in ``UserProfile.last_engagement_email_at`` and claimed atomically, so two
  overlapping runs can't both email the same person.
* Transactional mail (codes, receipts, publisher notices) never goes through here.
* Every email carries a signed one-click unsubscribe link (``/api/unsubscribe/``).
"""
from __future__ import annotations

import logging
from datetime import timedelta

from django.conf import settings
from django.db.models import F, OuterRef, Q, Subquery
from django.utils import timezone

from . import email_layout, emails
from .access import user_can_read
from .models import (
    Book,
    CollectionItem,
    CollectionPurchase,
    Payment,
    Purchase,
    ReadingProgress,
    UserProfile,
    profile_for,
)

logger = logging.getLogger("store")

KINDS = ("abandoned", "continue", "digest")
ABANDONED_MIN_AGE = timedelta(hours=1)
ABANDONED_MAX_AGE = timedelta(hours=48)
CONTINUE_MIN_IDLE = timedelta(days=7)
CONTINUE_MAX_IDLE = timedelta(days=30)
DIGEST_WINDOW_DAYS = 7
DIGEST_MAX_BOOKS = 5
EXPIRED_MESSAGE = "Expired before payment."  # set by PaymentHistoryView on stale rows


def gap() -> timedelta:
    return timedelta(days=int(getattr(settings, "ENGAGEMENT_EMAIL_GAP_DAYS", 3)))


def eligible_users(now=None):
    """Users who may receive marketing mail right now (consent, verified address,
    and not mailed within the gap)."""
    from django.contrib.auth import get_user_model

    now = now or timezone.now()
    return (
        get_user_model()
        .objects.filter(is_active=True)
        .exclude(email="")
        .filter(email_verification__email__iexact=F("email"))
        .exclude(profile__marketing_opt_in=False)
        .filter(
            Q(profile__isnull=True)
            | Q(profile__last_engagement_email_at__isnull=True)
            | Q(profile__last_engagement_email_at__lt=now - gap())
        )
    )


def claim(user, now=None) -> bool:
    """Atomically take this user's engagement-email slot. False if someone else
    (or an earlier kind in this run) already used it, or they opted out."""
    now = now or timezone.now()
    profile = profile_for(user)
    taken = (
        UserProfile.objects.filter(pk=profile.pk, marketing_opt_in=True)
        .filter(
            Q(last_engagement_email_at__isnull=True)
            | Q(last_engagement_email_at__lt=now - gap())
        )
        .update(last_engagement_email_at=now)
    )
    return bool(taken)


# ---------------------------------------------------------------------------
# Finding who to email
# ---------------------------------------------------------------------------

def abandoned_candidates(now):
    """{user: (payment, [all that user's unreminded abandoned payments])}."""
    window = Payment.objects.filter(
        created_at__lte=now - ABANDONED_MIN_AGE,
        created_at__gte=now - ABANDONED_MAX_AGE,
        reminder_sent_at__isnull=True,
        user__in=eligible_users(now),
    ).filter(
        Q(status=Payment.Status.CREATED)
        | Q(status=Payment.Status.FAILED, error_message=EXPIRED_MESSAGE)
    )
    out: dict = {}
    for payment in window.select_related("user", "book", "collection").order_by("-created_at"):
        item = payment.book if payment.kind == Payment.Kind.BOOK else payment.collection
        if item is None or not item.is_published:
            continue
        if payment.kind == Payment.Kind.BOOK:
            if user_can_read(payment.user, payment.book):
                continue
        elif CollectionPurchase.objects.filter(
            user=payment.user, collection=payment.collection
        ).exists():
            continue
        entry = out.setdefault(payment.user, {"payment": payment, "all": []})
        entry["all"].append(payment)
    return out


def continue_candidates(now):
    """{user: progress} for users whose MOST RECENT activity was a started-but-
    unfinished book 7-30 days ago (someone reading something else lately isn't nagged)."""
    latest = Subquery(
        ReadingProgress.objects.filter(user=OuterRef("pk"))
        .order_by("-updated_at", "-id")
        .values("id")[:1]
    )
    users = eligible_users(now).annotate(latest_progress_id=latest).filter(
        latest_progress_id__isnull=False
    )
    ids = {u.pk: u.latest_progress_id for u in users}
    out = {}
    rows = ReadingProgress.objects.filter(
        id__in=ids.values(),
        percent__gt=0,
        percent__lt=100,
        updated_at__lte=now - CONTINUE_MIN_IDLE,
        updated_at__gte=now - CONTINUE_MAX_IDLE,
        book__is_published=True,
    ).select_related("book__author", "user")
    for progress in rows:
        if user_can_read(progress.user, progress.book):
            out[progress.user] = progress
    return out


def new_releases(now):
    since = (now - timedelta(days=DIGEST_WINDOW_DAYS)).date()
    return list(
        Book.objects.filter(is_published=True, published__gte=since)
        .select_related("author", "category")
        .order_by("-published", "-id")[:200]
    )


def digest_books_for(user, releases):
    """Up to 5 of ``releases`` for ``user``: from categories they've bought in, or
    all of them if they have none. Never a book they already own."""
    owned = set(Purchase.objects.filter(user=user).values_list("book_id", flat=True))
    cats = set(
        Book.objects.filter(
            Q(purchases__user=user)
            | Q(id__in=CollectionItem.objects.filter(collection__purchases__user=user).values("book_id"))
        )
        .exclude(category__isnull=True)
        .values_list("category_id", flat=True)
    )
    pool = [b for b in releases if b.id not in owned]
    if cats:
        pool = [b for b in pool if b.category_id in cats]
    return pool[:DIGEST_MAX_BOOKS]


# ---------------------------------------------------------------------------
# Writing the emails
# ---------------------------------------------------------------------------

def _unsubscribe_url(user) -> str:
    from .feature_views import unsubscribe_token

    return f"{settings.API_PUBLIC_URL}/api/unsubscribe/?token={unsubscribe_token(user)}"


def _wrap(user, heading: str, intro: str, items: list[tuple[str, str, str]], cta: tuple[str, str]):
    """(text, html) for one email. ``items`` are (title, subtitle, url)."""
    unsub = _unsubscribe_url(user)
    lines = [f"Hi {user.username},", "", intro, ""]
    for title, sub, url in items:
        lines += [f"- {title}" + (f" ({sub})" if sub else ""), f"  {url}"]
    lines += ["", f"{cta[0]}: {cta[1]}", "", "--", f"Don't want these emails? Unsubscribe: {unsub}"]
    html = email_layout.render_email(
        heading=heading,
        greeting=f"Hi {user.username},",
        paragraphs=[intro],
        items=items,
        button=cta,
        preheader=intro[:120],
        recipient=getattr(user, "email", ""),
        unsubscribe_url=unsub,
    )
    return "\n".join(lines) + "\n", html, unsub


def _site(path: str) -> str:
    return f"{settings.SITE_URL}{path}"


def _compose_abandoned(user, payment):
    if payment.kind == Payment.Kind.BOOK:
        title, url = payment.book.title, _site(f"/books/{payment.book_id}")
    else:
        title, url = payment.collection.title, _site(f"/collections/{payment.collection.slug}")
    text, html, unsub = _wrap(
        user,
        "You left something behind",
        "You started checking out but didn't finish. It's still waiting for you:",
        [(title, "", url)],
        ("Complete your purchase", url),
    )
    return f"Still thinking about {title}?", text, html, unsub


# Typical reading pace for the "about N minutes left" line when only pages are known.
MINUTES_PER_PAGE = 1.5


def _minutes(seconds: float) -> str:
    m = max(1, round(seconds / 60))
    if m < 60:
        return f"{m} minute{'s' if m != 1 else ''}"
    h, rest = divmod(m, 60)
    return f"{h} h {rest} min" if rest else f"{h} hour{'s' if h != 1 else ''}"


def continue_details(progress) -> dict:
    """Where a "continue" email should send the reader and what to say: the format
    they last used (straight into the player, which resumes the position), and
    roughly how long is left in it."""
    book = progress.book
    medium = progress.last_medium or (
        "listen" if progress.audio_position > 0
        else "watch" if progress.video_position > 0
        else "read"
    )
    path, verb, left = f"/books/{book.id}", "Keep reading", ""
    if medium == "listen" and book.audio_file:
        path, verb = f"/listen/{book.id}", "Keep listening"
        if book.audio_duration:
            remaining = book.audio_duration - progress.audio_position
            if remaining > 30:
                left = f"About {_minutes(remaining)} of listening left."
    elif medium == "watch" and (book.video_file or book.video_url):
        path, verb = f"/watch/{book.id}", "Keep watching"
        if book.video_duration:
            remaining = book.video_duration - progress.video_position
            if remaining > 30:
                left = f"About {_minutes(remaining)} of video left."
    elif book.pdf_file:
        path = f"/read/{book.id}"
        if book.page_count and book.page_count > progress.last_page:
            pages = book.page_count - progress.last_page
            left = (
                f"{pages} page{'s' if pages != 1 else ''} to go, "
                f"about {_minutes(pages * MINUTES_PER_PAGE * 60)} at an easy pace."
            )
    return {"url": _site(path), "verb": verb, "left": left}


def _compose_continue(user, progress):
    book = progress.book
    info = continue_details(progress)
    intro = f"You're {round(progress.percent)}% of the way through. A little each day adds up."
    if info["left"]:
        intro = f"{intro} {info['left']}"
    text, html, unsub = _wrap(
        user,
        "Pick up where you left off",
        intro,
        [(book.title, f"by {book.author.name}", info["url"])],
        (info["verb"], info["url"]),
    )
    return f"Continue {book.title}", text, html, unsub


def _compose_digest(user, books):
    items = [(b.title, f"by {b.author.name}", _site(f"/books/{b.id}")) for b in books]
    text, html, unsub = _wrap(
        user,
        "New on Vaasi this week",
        "Fresh titles we think you'll like:",
        items,
        ("Browse the catalogue", _site("/books")),
    )
    return "New on Vaasi this week", text, html, unsub


# ---------------------------------------------------------------------------
# Running
# ---------------------------------------------------------------------------

def run(kinds=KINDS, *, dry_run=False, limit=None, now=None, log=None) -> dict:
    """Send (or, with ``dry_run``, just list) the engagement emails.

    ``kinds`` run in priority order abandoned > continue > digest, and a user gets
    at most one email per run (their slot is claimed by the first kind that
    reaches them). Returns ``{"abandoned": n, "continue": n, "digest": n}``."""
    now = now or timezone.now()
    log = log or (lambda msg: None)
    counts = {k: 0 for k in KINDS}
    sent_total = 0
    claimed_in_dry_run: set = set()

    def try_send(kind, user, compose):
        nonlocal sent_total
        if limit is not None and sent_total >= limit:
            return False
        if dry_run:
            if user.pk in claimed_in_dry_run:
                return False
            claimed_in_dry_run.add(user.pk)
            log(f"[dry-run] {kind}: would email user {user.pk} ({user.username})")
        else:
            if not claim(user, now):
                return False
            subject, text, html, unsub = compose()
            emails.send_marketing(user, subject, text, html, unsubscribe_url=unsub)
            log(f"{kind}: emailed user {user.pk} ({user.username})")
        counts[kind] += 1
        sent_total += 1
        return True

    if "abandoned" in kinds:
        for user, entry in abandoned_candidates(now).items():
            payment = entry["payment"]
            if try_send("abandoned", user, lambda u=user, p=payment: _compose_abandoned(u, p)):
                if not dry_run:
                    Payment.objects.filter(pk__in=[p.pk for p in entry["all"]]).update(
                        reminder_sent_at=now
                    )
    if "continue" in kinds:
        for user, progress in continue_candidates(now).items():
            try_send("continue", user, lambda u=user, p=progress: _compose_continue(u, p))
    if "digest" in kinds:
        releases = new_releases(now)
        if releases:
            for user in eligible_users(now).order_by("id"):
                if limit is not None and sent_total >= limit:
                    break
                books = digest_books_for(user, releases)
                if books:
                    try_send("digest", user, lambda u=user, b=books: _compose_digest(u, b))
    return counts
