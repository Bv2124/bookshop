"""Per-account login lockout (audit M4).

DRF's throttles key on the client IP. That bounds one attacker on one connection
but does nothing about the realistic attack: a botnet trying the same account
from thousands of addresses, each staying comfortably under the per-IP limit.
This module adds the missing axis — a counter per *username* — so an account
locks after ``LOGIN_MAX_FAILURES`` wrong passwords regardless of where they came
from, and stays locked for ``LOGIN_LOCKOUT_SECONDS``.

Counters live in the cache, keyed by username, and are cleared on any successful
login. Two consequences worth knowing:

* **A shared cache is required for this to be effective.** With the default
  per-process ``LocMemCache`` each worker counts separately, so the real ceiling
  is ``LOGIN_MAX_FAILURES x workers``. Set ``DJANGO_REDIS_URL`` in production —
  the same requirement the throttles already have (see settings).
* **This is deliberately open to a lockout DoS**: someone who knows a username
  can keep it locked. That trade (temporary denial vs. silent account takeover)
  is the standard one, and the window is short by design. If it becomes a
  problem, the usual next step is to skip the lock for IPs that have recently
  authenticated successfully rather than to raise the ceiling.

The username is hashed into the cache key so raw usernames aren't sitting in
Redis, and lookups are case-insensitive to match ``RegisterSerializer``'s
case-insensitive uniqueness rule.
"""
from __future__ import annotations

import hashlib

from django.conf import settings
from django.core.cache import cache

_PREFIX = "login-fail:"


def _max_failures() -> int:
    return int(getattr(settings, "LOGIN_MAX_FAILURES", 10))


def _lockout_seconds() -> int:
    return int(getattr(settings, "LOGIN_LOCKOUT_SECONDS", 900))


def _key(username: str) -> str:
    digest = hashlib.sha256((username or "").strip().lower().encode("utf-8")).hexdigest()
    return f"{_PREFIX}{digest[:32]}"


def is_locked(username: str) -> bool:
    """True when this account has too many recent failures."""
    if _max_failures() <= 0:  # 0/negative disables the feature
        return False
    return (cache.get(_key(username)) or 0) >= _max_failures()


def record_failure(username: str) -> int:
    """Count one failed attempt; returns the new total.

    The TTL is refreshed on every failure so sustained guessing keeps the
    account locked rather than letting the window slide open.
    """
    if _max_failures() <= 0:
        return 0  # feature disabled — don't write counters nobody reads
    key = _key(username)
    count = (cache.get(key) or 0) + 1
    cache.set(key, count, timeout=_lockout_seconds())
    return count


def clear(username: str) -> None:
    """Reset after a successful login."""
    cache.delete(_key(username))


def retry_after() -> int:
    """Seconds a locked-out client should wait before trying again."""
    return _lockout_seconds()
