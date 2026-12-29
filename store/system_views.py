"""Admin "System setup" endpoints: a health check of the deployment's configuration
and a button to send a test email.

Nothing here ever returns a secret. Passwords and API keys are reported as
set / not set, and the SMTP user is masked (``vi***@gmail.com``). Changing the
settings still happens in the server's environment (``.env`` / the host's
dashboard): a web form that stores an SMTP password in the database would make a
stolen admin session into a stolen mail account.
"""
from __future__ import annotations

import logging
import smtplib
import socket
import ssl

from django.conf import settings
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView

from . import brevo_backend, email_layout, emails

logger = logging.getLogger("store.config")

OK, WARN, ERROR = "ok", "warn", "error"


def _mask_email(value: str) -> str:
    if not value:
        return ""
    local, _, domain = value.partition("@")
    if not domain:
        return value[:2] + "***"
    return f"{local[:2]}{'*' * max(len(local) - 2, 3)}@{domain}"


def _check(id_: str, label: str, state: str, detail: str, fix: str = "") -> dict:
    return {"id": id_, "label": label, "status": state, "detail": detail, "fix": fix}


def email_summary() -> dict:
    backend = str(getattr(settings, "EMAIL_BACKEND", ""))
    smtp = backend.endswith("smtp.EmailBackend")
    user = getattr(settings, "EMAIL_HOST_USER", "") if smtp else ""
    from_addr = getattr(settings, "DEFAULT_FROM_EMAIL", "")
    if backend.endswith("BrevoEmailBackend"):
        return {
            "mode": "brevo",
            "host": brevo_backend.API_HOST,
            "port": 443,
            "use_tls": True,
            "use_ssl": True,
            "user": "",
            "has_password": bool(getattr(settings, "BREVO_API_KEY", "")),
            "from_address": from_addr,
            "async_send": bool(getattr(settings, "EMAIL_SEND_ASYNC", True)),
        }
    return {
        "mode": "smtp" if smtp else "console",
        "host": getattr(settings, "EMAIL_HOST", "") if smtp else "",
        "port": getattr(settings, "EMAIL_PORT", None) if smtp else None,
        "use_tls": bool(getattr(settings, "EMAIL_USE_TLS", False)) if smtp else False,
        "use_ssl": bool(getattr(settings, "EMAIL_USE_SSL", False)) if smtp else False,
        "user": _mask_email(user),
        "has_password": bool(getattr(settings, "EMAIL_HOST_PASSWORD", "")) if smtp else False,
        "from_address": from_addr,
        "async_send": bool(getattr(settings, "EMAIL_SEND_ASYNC", True)),
    }


def build_checks() -> list[dict]:
    """One row per thing the site needs in order to work, with how to fix it."""
    checks: list[dict] = []
    mail = email_summary()
    from_addr = mail["from_address"]
    raw_user = getattr(settings, "EMAIL_HOST_USER", "")

    if mail["mode"] == "console":
        checks.append(_check(
            "email", "Email delivery", WARN if settings.DEBUG else ERROR,
            "Emails are only printed in the server log, so verification and password-reset "
            "codes never reach anyone.",
            "Set DJANGO_BREVO_API_KEY (works on any host), or DJANGO_EMAIL_HOST, "
            "DJANGO_EMAIL_HOST_USER and DJANGO_EMAIL_HOST_PASSWORD for SMTP, then restart.",
        ))
    elif mail["mode"] == "brevo":
        placeholder = "you@" in from_addr or "example.com" in from_addr or from_addr.endswith(".local")
        checks.append(_check(
            "email", "Email delivery", WARN if placeholder else OK,
            f"Sending through the Brevo API as {from_addr}. "
            + ("The From address is still a placeholder." if placeholder
               else "Use “Send test email” to prove it end to end."),
            "Set DJANGO_DEFAULT_FROM_EMAIL to a sender verified in Brevo." if placeholder else "",
        ))
    elif not (raw_user and mail["has_password"]):
        checks.append(_check(
            "email", "Email delivery", ERROR,
            f"SMTP host {mail['host']} is set but the username or password is missing.",
            "Set DJANGO_EMAIL_HOST_USER and DJANGO_EMAIL_HOST_PASSWORD (for Gmail: an app password).",
        ))
    elif "you@" in from_addr or "example.com" in from_addr or from_addr.endswith(".local"):
        checks.append(_check(
            "email", "Email delivery", WARN,
            f"SMTP is configured, but the From address is still a placeholder ({from_addr}).",
            "Set DJANGO_DEFAULT_FROM_EMAIL to the address you send from.",
        ))
    else:
        checks.append(_check(
            "email", "Email delivery", OK,
            f"Sending through {mail['host']}:{mail['port']} as {mail['user']}. "
            "Use “Send test email” to prove it end to end.",
        ))

    keys = bool(settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET)
    dev = bool(getattr(settings, "PAYMENTS_DEV_CHECKOUT", False))
    if dev and not settings.DEBUG:
        checks.append(_check(
            "payments", "Payments", ERROR,
            "Developer checkout is on in production: every purchase is granted WITHOUT payment.",
            "Unset PAYMENTS_DEV_CHECKOUT immediately.",
        ))
    elif keys:
        checks.append(_check("payments", "Payments", OK, f"Razorpay keys are set ({settings.PAYMENTS_CURRENCY})."))
    elif dev:
        checks.append(_check(
            "payments", "Payments", WARN,
            "Developer checkout: purchases are granted without charging anyone (fine for testing).",
            "Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to take real payments.",
        ))
    else:
        checks.append(_check(
            "payments", "Payments", ERROR,
            "No Razorpay keys: checkout reports payments as unavailable.",
            "Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.",
        ))

    if getattr(settings, "USE_OBJECT_STORAGE", False):
        checks.append(_check("storage", "File storage", OK, "Covers, PDFs, audio and video are stored in a bucket."))
    else:
        checks.append(_check(
            "storage", "File storage", WARN if settings.DEBUG else ERROR,
            "Uploads are stored on this server's disk. On a host with an ephemeral disk "
            "they are lost on every deploy.",
            "Set AWS_STORAGE_BUCKET_NAME (and credentials) to use an S3-compatible bucket.",
        ))

    shared_cache = not str(settings.CACHES.get("default", {}).get("BACKEND", "")).endswith("LocMemCache")
    checks.append(
        _check("cache", "Shared cache", OK, "Rate limits and login lockout are shared across workers.")
        if shared_cache
        else _check(
            "cache", "Shared cache", WARN,
            "Rate limits and the login lockout use per-process memory, so they are weaker with several workers.",
            "Set DJANGO_REDIS_URL.",
        )
    )

    site = settings.SITE_URL
    local = "localhost" in site or "127.0.0.1" in site
    checks.append(
        _check(
            "site", "Site address", WARN if not settings.DEBUG else OK,
            f"Links in emails point to {site}.",
            "Set SITE_URL (and API_PUBLIC_URL) to your public address." if local and not settings.DEBUG else "",
        )
        if local
        else _check("site", "Site address", OK, f"Links in emails point to {site}.")
    )

    checks.append(
        _check(
            "debug", "Debug mode", ERROR,
            "DEBUG is on: detailed error pages can leak settings. Never run this in production.",
            "Set DJANGO_DEBUG=False.",
        )
        if settings.DEBUG and not local
        else _check("debug", "Debug mode", OK, "Debug mode is " + ("on (development)." if settings.DEBUG else "off."))
    )
    return checks


class AdminSystemStatusView(APIView):
    permission_classes = [permissions.IsAdminUser]

    def get(self, request):
        return Response(
            {
                "checks": build_checks(),
                "email": email_summary(),
                "site_url": settings.SITE_URL,
                "debug": bool(settings.DEBUG),
                "can_email_anyone": bool(request.user.is_superuser),
                "own_email": request.user.email or "",
            }
        )


class TestEmailThrottle(SimpleRateThrottle):
    """A handful of test emails an hour per admin: the button is a debugging tool,
    not a way to mail strangers."""

    scope = "admin_test_email"
    rate = "10/hour"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": request.user.pk}


def explain_mail_error(exc: Exception) -> str:
    """A fix-oriented message for a failed send. Never echoes the raw exception text
    (server banners can include account hints)."""
    if isinstance(exc, brevo_backend.BrevoError):
        if exc.status == 401:
            return "Brevo rejected the API key. Create a new one under SMTP & API → API keys and set DJANGO_BREVO_API_KEY."
        if exc.status == 403 or "sender" in exc.message.lower():
            return (
                "Brevo refused the sender. Verify DJANGO_DEFAULT_FROM_EMAIL under Senders, Domains & "
                "Dedicated IPs → Senders, and check the account is activated for transactional email."
            )
        if exc.status == 429:
            return "Brevo's sending limit was reached (300 emails a day on the free plan). Try again later."
        return f"Brevo refused the email (HTTP {exc.status}{', ' + exc.code if exc.code else ''}). Check the Brevo dashboard logs."
    if str(getattr(settings, "EMAIL_BACKEND", "")).endswith("BrevoEmailBackend") and isinstance(exc, OSError):
        return "Could not reach api.brevo.com. Check the server's outbound internet access."
    host = getattr(settings, "EMAIL_HOST", "") or "the mail server"
    port = getattr(settings, "EMAIL_PORT", "")
    if isinstance(exc, smtplib.SMTPAuthenticationError):
        return (
            f"{host} rejected the username or password (code {exc.smtp_code}). For Gmail, use a "
            "16-letter app password (not your normal password) from an account with 2-Step Verification on."
        )
    if isinstance(exc, smtplib.SMTPServerDisconnected):
        return (
            f"{host} closed the connection during login. This usually means the password was "
            "pasted wrongly (extra characters or brackets). Re-copy the app password and restart the server."
        )
    if isinstance(exc, (smtplib.SMTPSenderRefused, smtplib.SMTPRecipientsRefused)):
        return (
            "The mail server refused the sender or recipient address. "
            "Check DJANGO_DEFAULT_FROM_EMAIL matches the account you log in with."
        )
    if isinstance(exc, smtplib.SMTPResponseException):
        return f"{host} answered with an error (code {exc.smtp_code}). Check the account's sending limits and security alerts."
    if isinstance(exc, (socket.timeout, TimeoutError, ConnectionError, socket.gaierror, OSError)):
        return (
            f"Could not reach {host}:{port}. Check the host name and port, and that your network or "
            "hosting provider allows outbound SMTP (many block port 587)."
        )
    if isinstance(exc, (ssl.SSLError, smtplib.SMTPNotSupportedError)):
        return (
            "The TLS settings do not match the server. Port 587 needs DJANGO_EMAIL_USE_TLS=True; "
            "port 465 needs DJANGO_EMAIL_USE_SSL=True instead."
        )
    return f"The email could not be sent ({type(exc).__name__}). Check the server log for details."


class AdminTestEmailView(APIView):
    """Send a real, branded test message and report exactly what happened."""

    permission_classes = [permissions.IsAdminUser]
    throttle_classes = [TestEmailThrottle]

    def post(self, request):
        to = (request.data.get("to") or "").strip() or request.user.email
        if not to or "@" not in to or len(to) > 254:
            return Response(
                {"detail": "Enter an email address to send the test to (your own account has none)."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if to.lower() != (request.user.email or "").lower() and not request.user.is_superuser:
            return Response(
                {"detail": "You can send a test to your own address. Only a superuser can pick another."},
                status=status.HTTP_403_FORBIDDEN,
            )
        if emails.is_console_backend():
            return Response(
                {
                    "ok": False,
                    "detail": "Email is not configured: messages are only printed in the server log. "
                    "Set DJANGO_BREVO_API_KEY (or DJANGO_EMAIL_HOST and the login details) first.",
                },
                status=status.HTTP_200_OK,
            )

        mail = email_summary()
        subject = "Vaasi test email"
        text = (
            "This is a test email from your Vaasi admin console.\n\n"
            f"Sent through {mail['host']}:{mail['port']}. If you can read this, signup codes, "
            "receipts and publisher notices will reach people too.\n"
        )
        html = email_layout.render_email(
            heading="Your email setup works",
            greeting=f"Hi {request.user.username},",
            paragraphs=["This is a test message from the Vaasi admin console. If it reached your inbox, "
                        "verification codes, receipts and publisher notices will be delivered too."],
            details=[
                ("Mail server", f"{mail['host']}:{mail['port']}"),
                ("Sending as", mail["user"] or "-"),
                ("From address", mail["from_address"]),
                ("Encryption", "SSL" if mail["use_ssl"] else "STARTTLS" if mail["use_tls"] else "None"),
            ],
            button=("Open Vaasi", settings.SITE_URL),
            preheader="Your Vaasi email settings are working.",
            recipient=to,
        )
        try:
            emails.deliver_or_raise(to, subject, text, html)
        except Exception as exc:  # noqa: BLE001 - reported to the admin in words
            logger.warning("Admin test email to %s failed: %s", _mask_email(to), type(exc).__name__)
            return Response({"ok": False, "detail": explain_mail_error(exc)}, status=status.HTTP_200_OK)
        logger.info("Admin %s sent a test email to %s.", request.user.pk, _mask_email(to))
        return Response({"ok": True, "to": to})
