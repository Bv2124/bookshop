"""Reading streaks: one ``ReadingActivity`` row per user per active day.

Timezone: the app has no per-user timezone, so a single zone defines "a day" for
everyone - ``settings.ACTIVITY_TIMEZONE`` (defaults to ``TIME_ZONE``, i.e. UTC).
Set ``ACTIVITY_TIMEZONE=Asia/Kolkata`` (for example) so the day rolls over at the
readers' local midnight. ``today()`` is the only place that decides it.
"""
from __future__ import annotations

from datetime import date, timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone

from .models import ReadingActivity


def _zone() -> ZoneInfo:
    return ZoneInfo(getattr(settings, "ACTIVITY_TIMEZONE", None) or settings.TIME_ZONE or "UTC")


def today() -> date:
    return timezone.now().astimezone(_zone()).date()


def record(user, *, day: date | None = None) -> None:
    """Note that ``user`` read/listened/watched today. One UPDATE in the common case
    (the row exists), an INSERT on the first save of the day. Never raises: a
    streak is a nicety and must not break saving a reader's position."""
    day = day or today()
    try:
        updated = ReadingActivity.objects.filter(user=user, date=day).update(
            events=F("events") + 1
        )
        if not updated:
            try:
                with transaction.atomic():
                    ReadingActivity.objects.create(user=user, date=day, events=1)
            except IntegrityError:  # a parallel save created it first
                ReadingActivity.objects.filter(user=user, date=day).update(
                    events=F("events") + 1
                )
    except Exception:  # noqa: BLE001 - see docstring
        import logging

        logging.getLogger("store").warning("Could not record reading activity", exc_info=True)


def streak_stats(user, *, now_day: date | None = None) -> dict:
    """{current_streak, longest_streak, active_days_last_30, today_active, last_7}.

    ``last_7`` is oldest -> newest, ending today. The current streak stays alive
    through a day with no activity yet (it ends yesterday), and drops to 0 only once
    a whole day has been missed."""
    today_ = now_day or today()
    days = set(ReadingActivity.objects.filter(user=user).values_list("date", flat=True))

    current = 0
    cursor = today_ if today_ in days else today_ - timedelta(days=1)
    while cursor in days:
        current += 1
        cursor -= timedelta(days=1)

    longest = run = 0
    previous = None
    for d in sorted(days):
        run = run + 1 if previous is not None and d - previous == timedelta(days=1) else 1
        longest = max(longest, run)
        previous = d

    return {
        "current_streak": current,
        "longest_streak": longest,
        "active_days_last_30": sum(
            1 for d in days if today_ - timedelta(days=29) <= d <= today_
        ),
        "today_active": today_ in days,
        "last_7": [(today_ - timedelta(days=6 - i)) in days for i in range(7)],
    }
