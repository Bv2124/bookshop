"""Transport-level speed-ups for the API: compression and HTTP caching headers.

Both matter most on slow/mobile links (and Render's free tier, where every byte
and round trip counts):

* ``JSONGZipMiddleware`` gzips JSON/CSV bodies (typically 70-85% smaller). Django's
  stock GZipMiddleware would also try to compress the streamed book PDFs/audio/
  video - and break their HTTP Range support - so this subclass only touches
  non-streaming JSON and CSV responses.
* ``ApiCacheControlMiddleware`` tells browsers/CDNs what they may reuse:
  anonymous catalogue GETs for a short time (stale-while-revalidate), everything
  signed-in as ``private, no-cache`` so it is revalidated with an ETag (the 304
  has no body) and never shared between users.
"""
import logging

from django.conf import settings
from django.core.exceptions import MiddlewareNotUsed
from django.middleware.gzip import GZipMiddleware
from django.utils.cache import patch_vary_headers

_COMPRESSIBLE = ("application/json", "text/csv")


class JSONGZipMiddleware(GZipMiddleware):
    def process_response(self, request, response):
        if response.streaming:
            return response
        ctype = response.get("Content-Type", "").split(";")[0].strip().lower()
        if ctype not in _COMPRESSIBLE:
            return response
        return super().process_response(request, response)


# Catalogue data any visitor may see; cached briefly when requested anonymously.
_PUBLIC_PREFIXES = (
    "/api/books/",
    "/api/collections/",
    "/api/authors/",
    "/api/publishers/",
    "/api/reviews/",
    "/api/categories/",
)
# Never reuse these, even privately (credentials, money, one-time codes).
_NO_STORE_PREFIXES = ("/api/auth/", "/api/payments/")
# Per-user or media endpoints that manage their own headers / must stay fresh.
_PRIVATE_ONLY_SUFFIXES = ("/quiz/", "/progress/", "/certificate/")
_MEDIA_PARTS = ("/file/", "/audio/", "/video/", "/media-ticket/")

PUBLIC_CACHE = "public, max-age=30, stale-while-revalidate=120"


class ForwardedForDiagnosticMiddleware:
    """Temporary aid for tuning DJANGO_NUM_PROXIES: logs the proxy address chain
    of the first few API requests. Off unless DJANGO_LOG_FORWARDED_FOR is set.
    These are visitors' IP addresses, so switch it off again once read."""

    SAMPLES = 20

    def __init__(self, get_response):
        if not settings.LOG_FORWARDED_FOR:
            raise MiddlewareNotUsed
        self.get_response = get_response
        self.left = self.SAMPLES

    def __call__(self, request):
        if self.left > 0 and request.path.startswith("/api/"):
            self.left -= 1
            logging.getLogger("store.config").warning(
                "Forwarded-for chain: %r, remote address: %s",
                request.META.get("HTTP_X_FORWARDED_FOR", "")[:300],
                request.META.get("REMOTE_ADDR"),
            )
        return self.get_response(request)


class ApiCacheControlMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        path = request.path
        if (
            request.method not in ("GET", "HEAD")
            or response.status_code != 200
            or not path.startswith("/api/")
            or response.has_header("Cache-Control")  # media endpoints set their own
        ):
            return response

        signed_in = bool(request.META.get("HTTP_AUTHORIZATION"))
        if path.startswith(_NO_STORE_PREFIXES):
            response["Cache-Control"] = "no-store"
        elif (
            not signed_in
            and path.startswith(_PUBLIC_PREFIXES)
            and not path.endswith(_PRIVATE_ONLY_SUFFIXES)
            and not any(part in path for part in _MEDIA_PARTS)
        ):
            response["Cache-Control"] = PUBLIC_CACHE
        else:
            response["Cache-Control"] = "private, no-cache"
        # The same URL answers differently per user (is_owned, ownership-gated data).
        patch_vary_headers(response, ("Authorization",))
        return response
