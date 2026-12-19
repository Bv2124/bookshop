"""Google sign-in: verify a Google ID token server-side.

The browser gets a signed ID token ("credential") from Google Identity Services and
posts it to ``/api/auth/google/``. We never trust it as-is: Google's own
``tokeninfo`` endpoint checks the signature and expiry, and we then require the
audience to be OUR client id, the issuer to be Google and the email to be verified.
The token itself is never logged.
"""
from __future__ import annotations

import json
import logging
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from django.conf import settings

logger = logging.getLogger("store.auth")

TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"
_TIMEOUT = 5
_ISSUERS = ("accounts.google.com", "https://accounts.google.com")


def enabled() -> bool:
    return bool(getattr(settings, "GOOGLE_CLIENT_ID", ""))


def fetch_tokeninfo(credential: str) -> dict | None:
    """Ask Google to validate ``credential``. None on any failure (bad token,
    network error, timeout)."""
    url = f"{TOKENINFO_URL}?{urlencode({'id_token': credential})}"
    req = Request(url, headers={"Accept": "application/json"})
    try:
        with urlopen(req, timeout=_TIMEOUT) as resp:  # noqa: S310 (fixed https host)
            payload = json.loads(resp.read().decode("utf-8"))
    except HTTPError:
        return None  # Google says the token is invalid/expired
    except (URLError, TimeoutError, ValueError, OSError):
        logger.warning("Google tokeninfo was unreachable.")
        return None
    return payload if isinstance(payload, dict) else None


def verify_credential(credential: str) -> dict | None:
    """The verified claims ``{"email", "email_verified", "sub", "name", ...}`` for
    a Google ID token, or None if it isn't acceptable for this site."""
    if not credential or not isinstance(credential, str) or len(credential) > 4096:
        return None
    claims = fetch_tokeninfo(credential)
    if not claims:
        return None
    if claims.get("aud") != getattr(settings, "GOOGLE_CLIENT_ID", ""):
        logger.warning("Google sign-in rejected: wrong audience.")
        return None
    if claims.get("iss") not in _ISSUERS:
        return None
    if str(claims.get("email_verified", "")).lower() != "true":
        return None
    if not claims.get("email"):
        return None
    try:
        if claims.get("exp") is not None and int(claims["exp"]) < time.time():
            return None
    except (TypeError, ValueError):
        return None
    return claims
