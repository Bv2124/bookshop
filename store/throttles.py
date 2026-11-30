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
    """Tighter, dedicated limit for login/registration (brute-force defence).
    Rate comes from DEFAULT_THROTTLE_RATES['auth'] in settings."""

    scope = "auth"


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
