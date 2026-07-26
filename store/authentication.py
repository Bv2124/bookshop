"""Token authentication with an expiry window.

DRF's stock token never expires, so a leaked token is a permanent credential
(see the security review, finding B5). This subclass rejects tokens older than
``settings.TOKEN_TTL_SECONDS`` (0 disables expiry), deleting them so the client
is forced to re-authenticate. Login rotates an expired token — see LoginView.
"""
from django.conf import settings
from django.utils import timezone
from rest_framework.authentication import TokenAuthentication
from rest_framework.exceptions import AuthenticationFailed


def token_expired(token) -> bool:
    ttl = getattr(settings, "TOKEN_TTL_SECONDS", 0)
    if not ttl:
        return False
    return (timezone.now() - token.created).total_seconds() > ttl


class ExpiringTokenAuthentication(TokenAuthentication):
    def authenticate_credentials(self, key):
        user, token = super().authenticate_credentials(key)
        if token_expired(token):
            token.delete()
            raise AuthenticationFailed("Token has expired. Please log in again.")
        return user, token
