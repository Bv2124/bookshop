"""Django email backend that sends through Brevo's transactional HTTPS API.

Why not SMTP: Render's free web services block outbound traffic on the SMTP ports
(25, 465, 587), so Gmail/Brevo SMTP silently times out there. Brevo's API is plain
HTTPS on port 443, which every host allows.

Turned on by setting ``DJANGO_BREVO_API_KEY`` (see settings.py). Uses only the
standard library, so it adds no dependency.

Brevo's API has no way to embed an image as a ``cid:`` part, so the inline logo
that ``emails._InlineLogoEmail`` attaches is replaced here by a hosted copy
(``EMAIL_LOGO_URL``, default ``{SITE_URL}/email/vaasi-logo.png``, served from
``frontend/public``).
"""
from __future__ import annotations

import base64
import json
import logging
import urllib.error
import urllib.request
from email.mime.base import MIMEBase
from email.utils import getaddresses, parseaddr

from django.conf import settings
from django.core.mail.backends.base import BaseEmailBackend

from . import email_layout

logger = logging.getLogger("store.email")

API_URL = "https://api.brevo.com/v3/smtp/email"
API_HOST = "api.brevo.com"

# Headers Brevo builds itself; passing them through is rejected or ignored.
_SKIP_HEADERS = {"from", "to", "cc", "bcc", "reply-to", "subject", "content-type", "mime-version"}


class BrevoError(Exception):
    """Brevo refused the message. ``status`` is the HTTP code (0 = no answer)."""

    def __init__(self, status: int, code: str = "", message: str = ""):
        self.status = status
        self.code = code
        self.message = message
        super().__init__(f"Brevo API error {status} {code}: {message}".strip())


def logo_url() -> str:
    url = getattr(settings, "EMAIL_LOGO_URL", "") or ""
    return url or f"{settings.SITE_URL.rstrip('/')}/email/vaasi-logo.png"


def _contacts(addresses) -> list[dict]:
    out = []
    for name, addr in getaddresses(list(addresses or [])):
        if addr:
            out.append({"email": addr, **({"name": name} if name else {})})
    return out


def _attachments(message) -> list[dict]:
    out = []
    for att in message.attachments:
        if isinstance(att, MIMEBase):
            name = att.get_filename() or "attachment"
            content = att.get_payload(decode=True) or b""
        else:
            # Django 6 uses an EmailAttachment namedtuple; older ones a plain tuple.
            name, content = att[0], att[1]
        if isinstance(content, str):
            content = content.encode("utf-8")
        out.append({"name": name or "attachment", "content": base64.b64encode(content).decode("ascii")})
    return out


def build_payload(message) -> dict:
    """Translate a Django ``EmailMessage`` into a Brevo ``/v3/smtp/email`` body."""
    from_name, from_addr = parseaddr(message.from_email or settings.DEFAULT_FROM_EMAIL)
    payload: dict = {
        "sender": {"email": from_addr, "name": from_name or getattr(settings, "EMAIL_FROM_NAME", "Vaasi")},
        "to": _contacts(message.to),
        "subject": message.subject,
    }
    if message.cc:
        payload["cc"] = _contacts(message.cc)
    if message.bcc:
        payload["bcc"] = _contacts(message.bcc)
    if message.reply_to:
        reply = _contacts(message.reply_to[:1])
        if reply:
            payload["replyTo"] = reply[0]

    html = ""
    for alt in getattr(message, "alternatives", None) or []:
        content, mimetype = alt[0], alt[1]
        if mimetype == "text/html":
            html = content
            break
    if not html and getattr(message, "content_subtype", "plain") == "html":
        html = message.body
    elif message.body:
        payload["textContent"] = message.body
    if html:
        payload["htmlContent"] = html.replace(f"cid:{email_layout.LOGO_CID}", logo_url())
    if "textContent" not in payload and "htmlContent" not in payload:
        payload["textContent"] = " "  # Brevo requires one of the two

    headers = {k: str(v) for k, v in (message.extra_headers or {}).items() if k.lower() not in _SKIP_HEADERS}
    if headers:
        payload["headers"] = headers
    atts = _attachments(message)
    if atts:
        payload["attachment"] = atts
    return payload


def post(payload: dict, api_key: str, timeout: float) -> dict:
    """POST one message. Raises ``BrevoError`` on any refusal, ``OSError`` if unreachable."""
    req = urllib.request.Request(
        API_URL,
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={
            "api-key": api_key,
            "accept": "application/json",
            "content-type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 - fixed https URL
            body = resp.read()
    except urllib.error.HTTPError as exc:
        try:
            data = json.loads(exc.read() or b"{}")
        except ValueError:
            data = {}
        raise BrevoError(exc.code, str(data.get("code", "")), str(data.get("message", ""))) from None
    try:
        return json.loads(body or b"{}")
    except ValueError:
        return {}


class BrevoEmailBackend(BaseEmailBackend):
    def __init__(self, api_key=None, timeout=None, fail_silently=False, **kwargs):
        super().__init__(fail_silently=fail_silently, **kwargs)
        self.api_key = api_key or getattr(settings, "BREVO_API_KEY", "")
        self.timeout = timeout or getattr(settings, "EMAIL_TIMEOUT", None) or 15

    def send_messages(self, email_messages) -> int:
        sent = 0
        for message in email_messages or []:
            if not message.recipients():
                continue
            try:
                if not self.api_key:
                    raise BrevoError(401, "missing_api_key", "DJANGO_BREVO_API_KEY is not set")
                result = post(build_payload(message), self.api_key, self.timeout)
                logger.info("Brevo accepted %r (messageId=%s).", message.subject, result.get("messageId", "?"))
                sent += 1
            except Exception:
                if not self.fail_silently:
                    raise
                logger.exception("Brevo send of %r failed.", message.subject)
        return sent
