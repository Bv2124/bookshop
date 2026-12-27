"""First-party product analytics: a tiny event log and the funnel read from it.

Events are written by ``POST /api/events/`` and hold NO personal data: a numeric
user id (when signed in), a client-generated random session id, the page path and
a small bag of props (book id, kind of search...). Nothing is sent to a third
party. Old rows are removed by ``manage.py prune_events``.
"""
from __future__ import annotations

import json
from datetime import timedelta

from django.db.models import Case, CharField, Count, Value, When
from django.db.models.fields.json import KT
from django.db.models.functions import Cast, Concat
from django.utils import timezone

from .models import AnalyticsEvent, Book

ALLOWED_EVENTS = (
    "view_book",
    "begin_checkout",
    "purchase",
    "read_start",
    "listen_start",
    "watch_start",
    "quiz_complete",
    "signup_verify",
    "download_offline",
    "client_error",
    "wishlist_add",
    "search",
    "sample_open",
    "sample_end",
    "sample_cta",
    "promo_applied",
    # Learning flow: did people finish, and what kept them going.
    "read_complete",
    "listen_complete",
    "watch_complete",
    "format_switch",
    "chapter_complete",
    "checkpoint_answer",
    "moment_saved",
    "sleep_timer",
    "offline_nudge",
    "mini_player",
    "read_along",
    "daily_goal_met",
    "up_next_click",
    # First-visit "aha" flow on the home page (no account needed).
    "match_quiz_start",
    "match_quiz_complete",
    "match_quiz_share",
    "match_quiz_cta",
    "preview_play",
    "guest_bookmark",
)
# Started -> finished, per format (unique signed-in users), for the reports page.
COMPLETION = (
    ("read", "read_start", "read_complete"),
    ("listen", "listen_start", "listen_complete"),
    ("watch", "watch_start", "watch_complete"),
)
FUNNEL = ("view_book", "begin_checkout", "purchase")
PREVIEW_FUNNEL = ("sample_open", "sample_end", "sample_cta", "purchase")

MAX_PROPS_BYTES = 2048
MAX_PROP_KEYS = 20
MAX_KEY_LEN = 40
MAX_STR_LEN = 200
MAX_ERROR_MESSAGE_LEN = 300
MAX_PATH_LEN = 300
MAX_SESSION_LEN = 64

# Props are for ids and categories, never contact details - drop anything that
# looks like it (belt and braces; the client shouldn't send these anyway).
_FORBIDDEN_KEYS = ("email", "password", "passwd", "token", "secret", "phone", "mobile", "address")


def _clean_scalar(value, limit):
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, (int, float)):
        return value
    if isinstance(value, str):
        return value[:limit]
    return None  # nested objects/lists are dropped


def clean_props(name: str, props) -> dict:
    """A safe, small ``props`` dict from whatever the client sent. Never raises:
    junk is dropped or truncated. Strings are capped (300 chars for client_error
    messages, 200 otherwise); the result serializes to at most MAX_PROPS_BYTES."""
    if not isinstance(props, dict):
        return {}
    limit = MAX_ERROR_MESSAGE_LEN if name == "client_error" else MAX_STR_LEN
    out: dict = {}
    size = 2  # the braces
    for key, value in props.items():
        if len(out) >= MAX_PROP_KEYS:
            break
        if not isinstance(key, str) or not key or any(f in key.lower() for f in _FORBIDDEN_KEYS):
            continue
        key = key[:MAX_KEY_LEN]
        cleaned = _clean_scalar(value, limit)
        if cleaned is None and value is not None:
            continue
        try:
            piece = len(json.dumps({key: cleaned}, ensure_ascii=False).encode("utf-8"))
        except (TypeError, ValueError):
            continue
        if size + piece > MAX_PROPS_BYTES:
            continue
        out[key] = cleaned
        size += piece
    return out


def record(*, name, user, session, props, path) -> AnalyticsEvent | None:
    """Store one event. Unknown names are ignored (returns None)."""
    if name not in ALLOWED_EVENTS:
        return None
    session = session[:MAX_SESSION_LEN] if isinstance(session, str) and session else None
    path = path[:MAX_PATH_LEN] if isinstance(path, str) else ""
    return AnalyticsEvent.objects.create(
        name=name,
        user=user if user is not None and user.is_authenticated else None,
        session=session,
        props=clean_props(name, props),
        path=path,
    )


def prune(days: int) -> int:
    """Delete events older than ``days``; returns how many went."""
    cutoff = timezone.now() - timedelta(days=days)
    deleted, _ = AnalyticsEvent.objects.filter(created_at__lt=cutoff).delete()
    return deleted


def _rate(part, whole):
    return round(part / whole, 4) if whole else None


def _preview_report(events) -> dict:
    """What happens after a free sample is opened, and whether book-page viewers
    who opened one buy more often than those who didn't. ``events`` must carry the
    ``visitor`` annotation. A correlation, not proof: keen buyers peek more."""

    def visitors_of(name, qs=events):
        return qs.filter(name=name, visitor__isnull=False).values("visitor")

    def count(qs):
        return qs.aggregate(n=Count("visitor", distinct=True))["n"]

    openers = visitors_of("sample_open")
    steps = [
        {"name": name, "visitors": count(events.filter(name=name, visitor__in=openers))}
        for name in PREVIEW_FUNNEL
    ]
    for step in steps:
        step["rate_from_first"] = _rate(step["visitors"], steps[0]["visitors"])

    viewed = events.filter(name="view_book", visitor__isnull=False)
    bought = events.filter(name="purchase", visitor__in=visitors_of("view_book"))
    buy_rate = {}
    for key, narrow in (
        ("peeked", lambda qs: qs.filter(visitor__in=openers)),
        ("not_peeked", lambda qs: qs.exclude(visitor__in=openers)),
    ):
        viewers, buyers = count(narrow(viewed)), count(narrow(bought))
        buy_rate[key] = {"viewers": viewers, "buyers": buyers, "rate": _rate(buyers, viewers)}
    return {"steps": steps, "buy_rate": buy_rate}


def funnel_report(days: int = 30) -> dict:
    """Counts per event, unique users, the view -> checkout -> purchase funnel
    (distinct visitors per step: a signed-in user, else the session id), the ten
    most viewed books and the client error count. All aggregate queries."""
    since = timezone.now() - timedelta(days=days)
    events = AnalyticsEvent.objects.filter(created_at__gte=since)

    # A "visitor" is the signed-in user, or else the anonymous session id.
    visitor = Case(
        When(
            user__isnull=False,
            then=Concat(Value("u"), Cast("user_id", CharField()), output_field=CharField()),
        ),
        When(
            session__isnull=False,
            then=Concat(Value("s"), "session", output_field=CharField()),
        ),
        default=None,
        output_field=CharField(),
    )
    with_visitor = events.annotate(visitor=visitor)
    per_event = {
        row["name"]: row
        for row in with_visitor.values("name")
        .annotate(
            count=Count("id"),
            unique_users=Count("user", distinct=True),
            unique_visitors=Count("visitor", distinct=True),
        )
    }
    event_rows = [
        {
            "name": name,
            "count": per_event[name]["count"] if name in per_event else 0,
            "unique_users": per_event[name]["unique_users"] if name in per_event else 0,
            "unique_visitors": per_event[name]["unique_visitors"] if name in per_event else 0,
        }
        for name in ALLOWED_EVENTS
    ]

    steps, first, previous = [], None, None
    for name in FUNNEL:
        visitors = per_event[name]["unique_visitors"] if name in per_event else 0
        first = visitors if first is None else first
        steps.append(
            {
                "name": name,
                "visitors": visitors,
                "rate_from_previous": _rate(visitors, previous) if previous is not None else None,
                "rate_from_first": _rate(visitors, first) if steps else None,
            }
        )
        previous = visitors

    top = list(
        events.filter(name="view_book")
        .annotate(book_ref=KT("props__book_id"))
        .exclude(book_ref__isnull=True)
        .values("book_ref")
        .annotate(views=Count("id"))
        .order_by("-views")[:50]
    )
    views_by_book: dict[int, int] = {}
    for row in top:
        try:
            book_id = int(row["book_ref"])
        except (TypeError, ValueError):
            continue
        views_by_book[book_id] = views_by_book.get(book_id, 0) + row["views"]
    titles = dict(Book.objects.filter(id__in=views_by_book).values_list("id", "title"))
    top_books = [
        {"book_id": bid, "title": titles.get(bid, ""), "views": n}
        for bid, n in sorted(views_by_book.items(), key=lambda kv: -kv[1])
        if bid in titles
    ][:10]

    return {
        "days": days,
        "since": since.isoformat(),
        "events": event_rows,
        "funnel": steps,
        "preview": _preview_report(with_visitor),
        "top_viewed_books": top_books,
        "completion": [
            {
                "format": fmt,
                "started": started,
                "completed": completed,
                "rate": _rate(completed, started),
            }
            for fmt, start_name, done_name in COMPLETION
            for started, completed in [(
                per_event[start_name]["unique_users"] if start_name in per_event else 0,
                per_event[done_name]["unique_users"] if done_name in per_event else 0,
            )]
        ],
        "client_errors": per_event["client_error"]["count"] if "client_error" in per_event else 0,
    }
