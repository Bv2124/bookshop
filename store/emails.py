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
from pathlib import Path

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.core.mail import EmailMultiAlternatives
from django.db.models import Sum
from django.utils import timezone

from . import email_layout
from .models import EmailOTP

logger = logging.getLogger("store.auth")

CODE_LENGTH = 6


def _ttl() -> int:
    return int(getattr(settings, "OTP_TTL_SECONDS", 600))


def _max_attempts() -> int:
    return int(getattr(settings, "OTP_MAX_ATTEMPTS", 5))


def _resend_gap() -> int:
    return int(getattr(settings, "OTP_RESEND_SECONDS", 60))


def _daily_max_failures() -> int:
    return int(getattr(settings, "OTP_DAILY_MAX_FAILURES", 20))


def _failures_last_day(user, purpose: str) -> int:
    since = timezone.now() - timezone.timedelta(days=1)
    total = EmailOTP.objects.filter(
        user=user, purpose=purpose, created_at__gte=since
    ).aggregate(total=Sum("attempts"))["total"]
    return total or 0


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
    # The per-code cap alone resets with every new code, so also cap wrong
    # guesses per account over a day.
    cap = _daily_max_failures()
    if cap > 0 and _failures_last_day(user, purpose) >= cap:
        return False, "Too many incorrect attempts. Please try again tomorrow."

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

_LOGO_PATH = Path(__file__).resolve().parent / "email_assets" / "vaasi-logo.png"


def _logo_bytes() -> bytes | None:
    """The logo PNG, or None if the file is missing.

    Sent inline (``cid:``) rather than as a hosted URL: it renders even when the client
    blocks remote images, and on a developer machine where ``localhost`` is unreachable
    to Gmail."""
    try:
        return _LOGO_PATH.read_bytes()
    except OSError:
        logger.warning("Email logo %s is missing; sending without it.", _LOGO_PATH)
        return None


class _InlineLogoEmail(EmailMultiAlternatives):
    """An HTML email whose logo is embedded as a ``multipart/related`` part.

    Django 6 dropped the undocumented ``mixed_subtype = "related"`` trick (it now raises
    AttributeError, which silently killed every HTML email), and ``attach()`` can't place
    a part inside the HTML alternative. So the image is added to the finished MIME tree.
    """

    logo: bytes | None = None

    def message(self, *args, **kwargs):
        msg = super().message(*args, **kwargs)
        if self.logo and msg.is_multipart():
            html_part = next(
                (p for p in msg.iter_parts() if p.get_content_type() == "text/html"), None
            )
            if html_part is not None:
                html_part.add_related(
                    self.logo,
                    "image",
                    "png",
                    cid=f"<{email_layout.LOGO_CID}>",
                    disposition="inline",
                    filename="vaasi-logo.png",
                )
        return msg


def deliver_or_raise(to, subject, text, html="", headers=None) -> None:
    """Send ``text`` (and ``html`` as an alternative, with the logo inline) and let
    any transport error propagate. For the admin "send test email" button, which
    must tell the admin *why* a send failed; user-facing mail goes through
    :func:`_deliver`, which swallows errors on purpose."""
    msg = _InlineLogoEmail(
        subject,
        text,
        getattr(settings, "DEFAULT_FROM_EMAIL", "no-reply@vaasi.local"),
        [to],
        headers=headers or {},
    )
    if html:
        msg.attach_alternative(html, "text/html")
        msg.logo = _logo_bytes()
    msg.send(fail_silently=False)


def _deliver(to, subject, text, html="", headers=None) -> None:
    """Send ``text`` (and ``html`` as an alternative, with the logo inline)."""
    try:
        deliver_or_raise(to, subject, text, html, headers)
    except Exception:
        logger.exception("Failed to send %r email to a user.", subject)


def is_console_backend() -> bool:
    """True when mail is only printed to the log (no SMTP host configured)."""
    return str(getattr(settings, "EMAIL_BACKEND", "")).endswith("console.EmailBackend")


def _send_async() -> bool:
    """Hand SMTP delivery to a background thread, so a slow or dead mail server
    can't hold a web worker (there are only two) for its whole timeout while the
    visitor stares at a spinner. Only for real SMTP: the console/locmem backends
    are instant, and tests need the message in the outbox immediately."""
    backend = str(getattr(settings, "EMAIL_BACKEND", ""))
    return backend.endswith(("smtp.EmailBackend", "BrevoEmailBackend")) and bool(
        getattr(settings, "EMAIL_SEND_ASYNC", True)
    )


def _send(to: str, subject: str, body: str, html: str = "", headers=None) -> None:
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
            target=_deliver, args=(to, subject, body, html, headers), daemon=True
        ).start()
    else:
        _deliver(to, subject, body, html, headers)


def send_signup_code(user) -> None:
    """Email a fresh verification code (no-op if the user has no address)."""
    if not user.email:
        return
    code = issue(user, EmailOTP.Purpose.SIGNUP)
    minutes = _ttl() // 60
    _send(
        user.email,
        "Verify your Vaasi email address",
        f"Hi {user.username},\n\n"
        f"Your Vaasi verification code is: {code}\n\n"
        f"It expires in {minutes} minutes. If you didn't create this "
        f"account, you can ignore this message.\n",
        email_layout.render_email(
            heading="Confirm your email address",
            greeting=f"Hi {user.username},",
            paragraphs=[
                "Welcome to Vaasi! Enter this code to finish creating your account "
                "and start reading, listening and watching."
            ],
            code=code,
            code_caption="Your verification code",
            button=("Enter your code", f"{settings.SITE_URL}/verify-email"),
            footnote=f"The code expires in {minutes} minutes. If you didn't create a Vaasi "
            "account, you can safely ignore this email.",
            preheader=f"Your Vaasi verification code is {code}",
            recipient=user.email,
        ),
    )
    logger.info("Issued signup OTP for user=%s.", user.pk)


def send_reset_code(user) -> None:
    """Email a password-reset code. Quiet no-op for users without an address."""
    if not user.email:
        return
    code = issue(user, EmailOTP.Purpose.RESET)
    minutes = _ttl() // 60
    _send(
        user.email,
        "Reset your Vaasi password",
        f"Hi {user.username},\n\n"
        f"Your Vaasi password reset code is: {code}\n\n"
        f"Your username is: {user.username} (you can also sign in with this email address).\n\n"
        f"It expires in {minutes} minutes. If you didn't request a reset, "
        f"someone may have entered your address by mistake — you can safely "
        f"ignore this message and your password will not change.\n",
        email_layout.render_email(
            heading="Reset your password",
            greeting=f"Hi {user.username},",
            paragraphs=["We received a request to reset the password on your Vaasi account. "
                        "Use this code to choose a new one.",
                        f"Your username is {user.username}. You can also sign in with this email address."],
            code=code,
            code_caption="Your password reset code",
            button=("Reset password", f"{settings.SITE_URL}/reset-password"),
            footnote=f"The code expires in {minutes} minutes. If you didn't ask for this, someone may "
            "have typed your address by mistake. Ignore this email and your password will not change.",
            preheader=f"Your Vaasi password reset code is {code}",
            recipient=user.email,
        ),
    )
    logger.info("Issued reset OTP for user=%s.", user.pk)


def send_marketing(user, subject: str, text: str, html: str = "", *, unsubscribe_url: str = "") -> bool:
    """A reminder / new-release email: plain text plus (optionally) HTML, with a
    one-click ``List-Unsubscribe`` header. The caller has already checked consent
    and frequency (store/engagement.py). Returns False when there is no address."""
    to = getattr(user, "email", "")
    if not to:
        return False
    headers = {}
    if unsubscribe_url:
        headers["List-Unsubscribe"] = f"<{unsubscribe_url}>"
    _send(to, subject, text, html, headers)
    return True


def send_notice(user, subject: str, body: str, cta: tuple[str, str] | None = None) -> None:
    """A transactional notice (publisher/book decisions, payouts).

    ``body`` stays the plain-text message; the HTML twin is derived from it, so a
    notice written as text still gets the branded layout. ``cta`` is an optional
    ``(label, path-or-url)`` button. Best-effort and silent for users without an address."""
    to = getattr(user, "email", "")
    if not to:
        return
    greeting, paragraphs = email_layout.text_to_email(body)
    url = cta[1] if cta and cta[1].startswith("http") else (f"{settings.SITE_URL}{cta[1]}" if cta else "")
    _send(
        to,
        subject,
        body,
        email_layout.render_email(
            heading=subject,
            greeting=greeting,
            paragraphs=paragraphs,
            button=(cta[0], url) if cta else None,
            preheader=(paragraphs[0] if paragraphs else subject)[:120],
            recipient=to,
        ),
    )


def send_order_receipt(payment) -> None:
    """Confirmation mail for a settled, charged payment. Best-effort: a mail
    failure must never affect the purchase that already succeeded."""
    user = payment.user
    # A promo code that made the item free still gets a receipt (it shows the
    # discount); plain free grants don't.
    if not user.email or (payment.gateway in ("free",) and not payment.promo_code):
        return
    is_test = payment.gateway == "dev"
    test_note = (
        "\nThis was a TEST purchase made in developer mode - no money was charged.\n"
        if is_test
        else ""
    )
    discount_lines = ""
    rows = [("Item", payment.description)]
    if payment.promo_code and payment.discount_amount:
        original = payment.amount + payment.discount_amount
        discount_lines = (
            f"  Price:    {payment.currency} {original}\n"
            f"  Promo:    {payment.promo_code} (-{payment.currency} {payment.discount_amount})\n"
        )
        rows += [
            ("Price", f"{payment.currency} {original}"),
            ("Promo", f"{payment.promo_code} (-{payment.currency} {payment.discount_amount})"),
        ]
    rows += [
        ("Amount paid", f"{payment.currency} {payment.amount}"),
        ("Order id", str(payment.gateway_order_id)),
        ("Payment id", str(payment.gateway_payment_id or "-")),
    ]
    _send(
        user.email,
        f"Your Vaasi order: {payment.description}",
        f"Hi {user.username},\n\n"
        f"Thanks for your purchase. Here are the details:\n\n"
        f"  Item:     {payment.description}\n"
        f"{discount_lines}"
        f"  Amount:   {payment.currency} {payment.amount}\n"
        f"  Order id: {payment.gateway_order_id}\n"
        f"  Payment:  {payment.gateway_payment_id or '-'}\n"
        f"{test_note}\n"
        f"It is now in your library. Keep the order id handy if you ever need "
        f"to contact support.\n",
        email_layout.render_email(
            heading="Thanks for your purchase",
            greeting=f"Hi {user.username},",
            paragraphs=["Your order is confirmed and the title is now in your library."],
            details=rows,
            after=(["This was a TEST purchase made in developer mode. No money was charged."] if is_test else []),
            button=("Open your library", f"{settings.SITE_URL}/library"),
            footnote="Keep your order id handy if you ever need to contact support.",
            preheader=f"{payment.description} is now in your library.",
            recipient=user.email,
        ),
    )
