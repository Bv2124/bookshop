"""Site-wide rate limiting: every request, whatever it is.

DRF's throttles (settings.REST_FRAMEWORK) only see API views. Cover images under
/media/, static files, the Django admin and /healthz/ never reach DRF, so they had
no limit at all. ``RateLimitMiddleware`` sits at the top of the stack and counts
EVERY request per client in fixed one-minute windows, in the shared cache (Redis
in production when DJANGO_REDIS_URL is set). Over the limit -> 429 + Retry-After.

It is a flood guard, deliberately generous: real pages make many requests (a
store page loads ~20 covers, a PDF reader issues a Range request per page). The
fine-grained limits stay in DRF (login, payments, media tickets, samples, ...).

Who is "the client"? ``client_ident`` is the single answer, shared with every DRF
throttle (see StoreConfig.ready) so both layers agree:

* Server-side rendering from the Next.js frontend (Vercel) is one machine making
  requests for many visitors. It proves itself with the shared secret
  ``DJANGO_SSR_SECRET`` (sent as ``X-SSR-Key``) and gets its own, larger bucket
  instead of throttling every visitor's page render as one "anonymous IP".
* Everyone else is identified by IP, read from X-Forwarded-For using
  ``DJANGO_NUM_PROXIES`` exactly like DRF does. Set it to the number of proxies in
  front of Django (Render = 1; browser -> Vercel rewrite -> Render = 2). Use
  ``DJANGO_LOG_FORWARDED_FOR=1`` briefly to see the real chain in the logs.
"""
from __future__ import annotations

import hmac
import time

from django.conf import settings
from django.core.cache import cache
from django.http import HttpResponse, JsonResponse

SSR_HEADER = "HTTP_X_SSR_KEY"


def is_trusted_ssr(request) -> bool:
    """True when the request carries the frontend's server-render secret."""
    secret = getattr(settings, "SSR_SHARED_SECRET", "")
    sent = request.META.get(SSR_HEADER, "")
    return bool(secret) and bool(sent) and hmac.compare_digest(sent, secret)


def client_ip(request) -> str:
    """The client's IP, honouring REST_FRAMEWORK["NUM_PROXIES"] like DRF does."""
    meta = request.META
    remote = meta.get("REMOTE_ADDR", "") or ""
    xff = meta.get("HTTP_X_FORWARDED_FOR", "") or ""
    num_proxies = settings.REST_FRAMEWORK.get("NUM_PROXIES")
    addrs = [a.strip() for a in xff.split(",") if a.strip()]
    if num_proxies is not None:
        if num_proxies == 0 or not addrs:
            return remote
        return addrs[-min(num_proxies, len(addrs))]
    # DRF's default (NUM_PROXIES unset): trust the header's first address.
    return addrs[0] if addrs else remote


def client_ident(request) -> str:
    """The identity every rate limit counts against (see module docstring)."""
    if is_trusted_ssr(request):
        return "ssr"
    return client_ip(request) or "unknown"


def _parse_rate(rate: str) -> int:
    """'600/min' -> 600 requests per minute (the only window used here)."""
    count, _, period = str(rate).partition("/")
    if period not in ("m", "min", "minute"):
        raise ValueError(f"site rate limits are per minute, got {rate!r}")
    return int(count)


def _hit(key: str, limit: int, window: int = 60) -> tuple[bool, int]:
    """Count one request in the current window. Returns (allowed, retry_after_s)."""
    now = int(time.time())
    bucket = now // window
    cache_key = f"rl:{key}:{bucket}"
    # add() creates the counter atomically on the first hit; incr() is atomic on
    # Redis and on LocMemCache (one process), so concurrent requests are counted.
    if cache.add(cache_key, 1, timeout=window + 5):
        count = 1
    else:
        try:
            count = cache.incr(cache_key)
        except ValueError:  # expired between add() and incr()
            cache.add(cache_key, 1, timeout=window + 5)
            count = 1
    retry_after = (bucket + 1) * window - now
    return count <= limit, max(1, retry_after)


class RateLimitMiddleware:
    """Per-client request budget for EVERY request (see module docstring)."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        config = getattr(settings, "SITE_RATE_LIMIT", {})
        if not config.get("ENABLED", True):
            return self.get_response(request)

        ident = client_ident(request)
        if ident == "ssr":
            scope, rate = "ssr", config.get("SSR", "6000/min")
        elif request.path.startswith(config.get("WEBHOOK_PREFIX", "/api/payments/webhook/")):
            # Payment providers retry hard on errors; give them their own bucket so
            # a busy minute on the site can never make us drop a payment callback.
            scope, rate = "webhook", config.get("WEBHOOK", "600/min")
        else:
            scope, rate = "client", config.get("CLIENT", "600/min")

        allowed, retry_after = _hit(f"{scope}:{ident}", _parse_rate(rate))
        if allowed:
            return self.get_response(request)

        if request.path.startswith("/api/"):
            response = JsonResponse(
                {"detail": f"Too many requests. Please wait {retry_after} seconds and try again."},
                status=429,
            )
        else:
            response = HttpResponse("Too many requests. Please slow down.", status=429,
                                    content_type="text/plain; charset=utf-8")
        response["Retry-After"] = str(retry_after)
        response["Cache-Control"] = "no-store"
        return response
