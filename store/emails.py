"""Issue and verify one-time email codes (audit M2/M3).

Backs two flows:

* **signup** — confirm the address on a new account (``User.is_active`` stays
  True either way; verification is recorded, not enforced, so existing accounts
  keep working — see ``EmailOTP.Purpose``);
* **reset** — authorise a password change for someone who can't sign in.

Security model
--------------
The 6-digit code is generated with :mod:`secrets` and **never stored** — only a
salted hash via Django's password hashers. A database leak therefore can't reveal
live codes. Brute force is bounded on three axes:

* short expiry (``OTP_TTL_SECONDS``, default 10 min);
* a hard attempt cap per code (``OTP_MAX_ATTEMPTS``, default 5) after which the
  code is burned, so the search space is 5 guesses out of 1,000,000 — not 10^6;
* single use (``consumed_at``), and issuing a new code invalidates the old one,
  so only ever one code is live per (user, purpose).

``OTP_RESEND_SECONDS`` rate-limits issuance so the endpoint can't be used to mail
-bomb someone.

Enumeration
-----------
:func:`send_reset_code` is called from a view that responds identically whether
or not the address exists. This module therefore returns quietly (``None``) for
unknown users rather than raising — the caller must not branch on it in a way
that changes the response.
"""
from __future__ import annotations

import logging
import secrets
import threading

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.core.mail import send_mail
from django.utils import timezone

from .models import EmailOTP

logger = logging.getLogger("store.auth")

CODE_LENGTH = 6


def _ttl() -> int:
    return int(getattr(settings, "OTP_TTL_SECONDS", 600))


def _max_attempts() -> int:
    return int(getattr(settings, "OTP_MAX_ATTEMPTS", 5))


def _resend_gap() -> int:
    return int(getattr(settings, "OTP_RESEND_SECONDS", 60))


def _new_code() -> str:
    """A cryptographically-random zero-padded 6-digit code."""
    return f"{secrets.randbelow(10 ** CODE_LENGTH):0{CODE_LENGTH}d}"


def is_verified(user) -> bool:
    """True when the user has confirmed their *current* address by code."""
    record = getattr(user, "email_verification", None)
    return bool(record and record.is_current_for(user))


def requires_verification(user) -> bool:
    """Whether this account must confirm its email before signing in or buying.

    Staff are exempt (accounts made with ``createsuperuser``/promoted by an
    admin may predate verification, and locking them out would lock out the
    whole back office), as are accounts with no address at all — there is
    nothing to send a code to. Everyone else, including pre-existing members
    with an unconfirmed address, is asked to verify once.
    """
    return bool(user.email) and not user.is_staff and not is_verified(user)


def active_otp(user, purpose: str):
    """The user's live (unconsumed, unexpired) code for ``purpose``, if any."""
    return (
        EmailOTP.objects.filter(
            user=user, purpose=purpose, consumed_at__isnull=True,
            expires_at__gt=timezone.now(),
        )
        .order_by("-created_at")
        .first()
    )


def throttled(user, purpose: str) -> bool:
    """True when a code was issued too recently to send another."""
    gap = _resend_gap()
    if gap <= 0:
        return False
    latest = (
        EmailOTP.objects.filter(user=user, purpose=purpose)
        .order_by("-created_at")
        .first()
    )
    if not latest:
        return False
    return (timezone.now() - latest.created_at).total_seconds() < gap


def issue(user, purpose: str) -> str:
    """Create a code for ``user``, invalidating any previous one.

    Returns the plaintext code — the caller emails it and must not log or store
    it. Only the hash is persisted.
    """
    now = timezone.now()
    # One live code per (user, purpose): burn the others so an attacker can't
    # accumulate guesses across several outstanding codes.
    EmailOTP.objects.filter(
        user=user, purpose=purpose, consumed_at__isnull=True
    ).update(consumed_at=now)

    code = _new_code()
    EmailOTP.objects.create(
        user=user,
        purpose=purpose,
        code_hash=make_password(code),
        expires_at=now + timezone.timedelta(seconds=_ttl()),
    )
    return code


def verify(user, purpose: str, code: str) -> tuple[bool, str]:
    """Check ``code`` against the user's live OTP.

    Returns ``(ok, reason)``; ``reason`` is a user-safe message on failure. A
    correct code is consumed (single use). A wrong code increments ``attempts``
    and burns the OTP once the cap is hit.
    """
    otp = active_otp(user, purpose)
    if otp is None:
        return False, "That code has expired or was already used. Request a new one."

    if otp.attempts >= _max_attempts():
        otp.consumed_at = timezone.now()
        otp.save(update_fields=["consumed_at"])
        return False, "Too many incorrect attempts. Request a new code."

    if not check_password(str(code or ""), otp.code_hash):
        otp.attempts += 1
        fields = ["attempts"]
        if otp.attempts >= _max_attempts():
            otp.consumed_at = timezone.now()
            fields.append("consumed_at")
        otp.save(update_fields=fields)
        logger.info(
            "Bad OTP for user=%s purpose=%s (attempt %s/%s).",
            user.pk, purpose, otp.attempts, _max_attempts(),
        )
        remaining = max(0, _max_attempts() - otp.attempts)
        if remaining == 0:
            return False, "Too many incorrect attempts. Request a new code."
        return False, f"Incorrect code. {remaining} attempt(s) left."

    otp.consumed_at = timezone.now()
    otp.save(update_fields=["consumed_at"])
    return True, ""


# ---------------------------------------------------------------------------
# Sending
# ---------------------------------------------------------------------------

def _deliver(to: str, subject: str, body: str) -> None:
    try:
        send_mail(
            subject,
            body,
            getattr(settings, "DEFAULT_FROM_EMAIL", "no-reply@vaasi.local"),
            [to],
            fail_silently=False,
        )
    except Exception:
        logger.exception("Failed to send %r email to a user.", subject)


def _send_async() -> bool:
    """Hand SMTP delivery to a background thread, so a slow or dead mail server
    can't hold a web worker (there are only two) for its whole timeout while the
    visitor stares at a spinner. Only for real SMTP: the console/locmem backends
    are instant, and tests need the message in the outbox immediately."""
    backend = str(getattr(settings, "EMAIL_BACKEND", ""))
    return backend.endswith("smtp.EmailBackend") and bool(
        getattr(settings, "EMAIL_SEND_ASYNC", True)
    )


def _send(to: str, subject: str, body: str) -> None:
    """Send mail, swallowing transport errors.

    A dead SMTP host must not turn into a 500 that tells an attacker their
    target's address exists — and for the signup flow the account is already
    created, so failing the request would be worse than a missing email. The
    UI offers "Resend code" for the case where nothing arrives.
    """
    if not to:
        return
    if _send_async():
        threading.Thread(
            target=_deliver, args=(to, subject, body), daemon=True
        ).start()
    else:
        _deliver(to, subject, body)


def send_signup_code(user) -> None:
    """Email a fresh verification code (no-op if the user has no address)."""
    if not user.email:
        return
    code = issue(user, EmailOTP.Purpose.SIGNUP)
    _send(
        user.email,
        "Verify your Vaasi email address",
        f"Hi {user.username},\n\n"
        f"Your Vaasi verification code is: {code}\n\n"
        f"It expires in {_ttl() // 60} minutes. If you didn't create this "
        f"account, you can ignore this message.\n",
    )
    logger.info("Issued signup OTP for user=%s.", user.pk)


def send_reset_code(user) -> None:
    """Email a password-reset code. Quiet no-op for users without an address."""
    if not user.email:
        return
    code = issue(user, EmailOTP.Purpose.RESET)
    _send(
        user.email,
        "Reset your Vaasi password",
        f"Hi {user.username},\n\n"
        f"Your Vaasi password reset code is: {code}\n\n"
        f"It expires in {_ttl() // 60} minutes. If you didn't request a reset, "
        f"someone may have entered your address by mistake — you can safely "
        f"ignore this message and your password will not change.\n",
    )
    logger.info("Issued reset OTP for user=%s.", user.pk)


def send_notice(user, subject: str, body: str) -> None:
    """A plain transactional notice (publisher/book decisions, payouts).
    Best-effort and silent for users without an address."""
    _send(getattr(user, "email", ""), subject, body)


def send_order_receipt(payment) -> None:
    """Confirmation mail for a settled, charged payment. Best-effort: a mail
    failure must never affect the purchase that already succeeded."""
    user = payment.user
    if not user.email or payment.gateway in ("free",):
        return
    test_note = (
        "\nThis was a TEST purchase made in developer mode - no money was charged.\n"
        if payment.gateway == "dev"
        else ""
    )
    _send(
        user.email,
        f"Your Vaasi order: {payment.description}",
        f"Hi {user.username},\n\n"
        f"Thanks for your purchase. Here are the details:\n\n"
        f"  Item:     {payment.description}\n"
        f"  Amount:   {payment.currency} {payment.amount}\n"
        f"  Order id: {payment.gateway_order_id}\n"
        f"  Payment:  {payment.gateway_payment_id or '-'}\n"
        f"{test_note}\n"
        f"It is now in your library. Keep the order id handy if you ever need "
        f"to contact support.\n",
    )
