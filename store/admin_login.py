"""Per-account attempt limit for the Django admin login (same counter as the API,
kept under its own key so API guessing can't lock staff out of the admin)."""
from django.contrib.admin.forms import AdminAuthenticationForm
from django.core.exceptions import ValidationError

from . import lockout


class LockoutAdminAuthenticationForm(AdminAuthenticationForm):
    def clean(self):
        key = f"admin:{self.data.get('username', '')}"
        if lockout.is_locked(key):
            raise ValidationError(
                "Too many failed sign-in attempts for this account. Please try again later."
            )
        try:
            cleaned = super().clean()
        except ValidationError:
            lockout.record_failure(key)
            raise
        lockout.clear(key)
        return cleaned
