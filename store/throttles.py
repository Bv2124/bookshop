"""Rate limits for the auth endpoints.

Two complementary buckets guard login (SEC-4):

* :class:`AuthRateThrottle` is keyed by client IP. Behind a proxy the IP comes
  from X-Forwarded-For, which a client can spoof unless
  ``REST_FRAMEWORK["NUM_PROXIES"]`` is set (``DJANGO_NUM_PROXIES``).
* :class:`LoginUsernameThrottle` is keyed by the *target username*, so rotating
  IPs (real or spoofed) doesn't buy an attacker more guesses at one account.
"""
from rest_framework.throttling import AnonRateThrottle, SimpleRateThrottle, UserRateThrottle


class AuthRateThrottle(AnonRateThrottle):
    """Tighter, dedicated limit for the auth endpoints (brute-force defence).
    Rate comes from DEFAULT_THROTTLE_RATES['auth'] in settings.

    DRF's AnonRateThrottle *exempts signed-in users*, and ``@throttle_classes``
    replaces the project-wide user throttle — so endpoints that require a token
    (change password, verify email) used to have no limit at all. Key by user id
    when there is one, and by IP otherwise.
    """

    scope = "auth"

    def get_cache_key(self, request, view):
        user = getattr(request, "user", None)
        if user is not None and user.is_authenticated:
            ident = f"user-{user.pk}"
        else:
            ident = self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}


class SensitiveAuthThrottle(AuthRateThrottle):
    """Stricter bucket for endpoints that check a secret (current password,
    emailed code). Rate comes from DEFAULT_THROTTLE_RATES['auth_sensitive']."""

    scope = "auth_sensitive"


class LoginUsernameThrottle(SimpleRateThrottle):
    """Login attempts per username (case-insensitive), whatever the source IP.
    Rate comes from DEFAULT_THROTTLE_RATES['auth_user'] in settings."""

    scope = "auth_user"

    def get_cache_key(self, request, view):
        username = request.data.get("username")
        if not isinstance(username, str) or not username.strip():
            return None  # nothing to key on; the IP throttle still applies
        return self.cache_format % {
            "scope": self.scope,
            "ident": username.strip().lower(),
        }


class _PerUserMediaThrottle(SimpleRateThrottle):
    """Bucket per *user* for protected media. Signed-in requests are keyed by user
    id; ``<audio>`` / PDF.js requests that carry only a ``?ticket=`` are keyed by
    the user inside the (signature-checked) ticket, so the same reader shares one
    bucket whichever way they authenticate. Falls back to the client IP."""

    def get_cache_key(self, request, view):
        user = getattr(request, "user", None)
        if user is not None and user.is_authenticated:
            ident = f"user-{user.pk}"
        else:
            from .signing import read_media_ticket

            claim = read_media_ticket(request.query_params.get("ticket", ""))
            ident = f"user-{claim['user_id']}" if claim else self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}


class MediaTicketThrottle(_PerUserMediaThrottle):
    """Minting streaming tickets (one per medium opened). DEFAULT_THROTTLE_RATES['media_ticket']."""

    scope = "media_ticket"


class MediaStreamThrottle(_PerUserMediaThrottle):
    """The streaming endpoints. Generous, because PDF.js and <audio>/<video> issue
    many small Range requests. DEFAULT_THROTTLE_RATES['media_stream']."""

    scope = "media_stream"


class SiteAnonRateThrottle(AnonRateThrottle):
    """The project-wide visitor limit (DEFAULT_THROTTLE_RATES['anon']).

    Server-side renders from the Next.js frontend carry the shared SSR secret and
    are one machine fetching for many visitors: they are limited by the site-wide
    middleware's own "ssr" bucket instead (store/ratelimit.py), not here."""

    def allow_request(self, request, view):
        from .ratelimit import is_trusted_ssr

        return True if is_trusted_ssr(request) else super().allow_request(request, view)


class SiteUserRateThrottle(UserRateThrottle):
    """The project-wide signed-in limit (DEFAULT_THROTTLE_RATES['user'])."""

    def allow_request(self, request, view):
        from .ratelimit import is_trusted_ssr

        return True if is_trusted_ssr(request) else super().allow_request(request, view)
