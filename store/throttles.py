"""Rate limits for the auth endpoints.

Two complementary buckets guard login (SEC-4):

* :class:`AuthRateThrottle` is keyed by client IP. Behind a proxy the IP comes
  from X-Forwarded-For, which a client can spoof unless
  ``REST_FRAMEWORK["NUM_PROXIES"]`` is set (``DJANGO_NUM_PROXIES``).
* :class:`LoginUsernameThrottle` is keyed by the *target username*, so rotating
  IPs (real or spoofed) doesn't buy an attacker more guesses at one account.
"""
from rest_framework.throttling import AnonRateThrottle, SimpleRateThrottle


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
