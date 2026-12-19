"""Branded HTML for Vaasi's transactional and marketing emails.

One responsive, table-based layout (the only thing mail clients render reliably)
with the logo, a coloured accent bar, an optional one-time-code box, a details
table (receipts), a call-to-action button and a footer. Every email keeps a
plain-text twin: ``emails.py`` sends both as ``multipart/alternative``.

Everything dynamic goes through :func:`django.utils.html.escape`, so a username
or a publisher's feedback note can never inject markup. Styles are inline because
Gmail/Outlook strip ``<style>`` blocks in many cases. The logo is referenced as
``cid:vaasi-logo`` and attached inline by ``emails.py``, so it shows even when the
reader's client blocks remote images and on a ``localhost`` dev machine.
"""
from __future__ import annotations

from django.conf import settings
from django.utils.html import escape

LOGO_CID = "vaasi-logo"

# Brand palette (taken from the logo / app theme).
INK = "#1f1b4d"        # headings: the deep indigo of the wordmark
BODY = "#3f3d56"       # body copy
MUTED = "#6b6985"      # captions, footer
ACCENT = "#6d28d9"     # buttons, links
BG = "#f3f2f9"         # page background
LINE = "#e6e4f1"       # hairlines

FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"


def _p(text: str) -> str:
    return (
        f'<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:{BODY}">'
        f"{escape(text).replace(chr(10), '<br>')}</p>"
    )


def _code_box(code: str, caption: str) -> str:
    digits = "&nbsp;".join(escape(c) for c in code) if len(code) <= 8 else escape(code)
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 20px">'
        f'<tr><td align="center" style="background:#f6f3ff;border:1px solid #ddd3fb;border-radius:12px;padding:22px 12px">'
        f'<div style="font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:{MUTED};margin:0 0 8px">'
        f"{escape(caption)}</div>"
        f'<div style="font-family:SFMono-Regular,Consolas,\'Liberation Mono\',Menlo,monospace;'
        f'font-size:34px;line-height:40px;font-weight:700;letter-spacing:.18em;color:{INK}">{digits}</div>'
        "</td></tr></table>"
    )


def _details(rows: list[tuple[str, str]]) -> str:
    body = "".join(
        "<tr>"
        f'<td style="padding:10px 0;border-bottom:1px solid {LINE};font-size:14px;color:{MUTED};width:38%;vertical-align:top">'
        f"{escape(label)}</td>"
        f'<td align="right" style="padding:10px 0;border-bottom:1px solid {LINE};font-size:14px;color:{INK};'
        f'font-weight:600;vertical-align:top;word-break:break-word">{escape(value)}</td>'
        "</tr>"
        for label, value in rows
    )
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
        f'style="margin:4px 0 22px;border-top:1px solid {LINE}">{body}</table>'
    )


def _items(items: list[tuple[str, str, str]]) -> str:
    """(title, subtitle, url) rows for the reminder / new-release lists."""
    rows = "".join(
        f'<tr><td style="padding:12px 14px;border:1px solid {LINE};border-radius:10px;font-size:15px;color:{INK}">'
        f'<a href="{escape(url)}" style="color:{INK};font-weight:700;text-decoration:none">{escape(title)}</a>'
        + (f'<div style="font-size:13px;color:{MUTED};margin-top:2px">{escape(sub)}</div>' if sub else "")
        + "</td></tr><tr><td style=\"height:8px;line-height:8px;font-size:8px\">&nbsp;</td></tr>"
        for title, sub, url in items
    )
    return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 14px">{rows}</table>'


def _button(label: str, url: str) -> str:
    # Table-cell button: a padded <a> alone collapses in Outlook.
    return (
        '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 22px"><tr>'
        f'<td align="center" bgcolor="{ACCENT}" style="border-radius:10px">'
        f'<a href="{escape(url)}" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:700;'
        f'color:#ffffff;text-decoration:none;border-radius:10px">{escape(label)}</a></td></tr></table>'
    )


def render_email(
    *,
    heading: str,
    greeting: str = "",
    paragraphs: list[str] | tuple[str, ...] = (),
    code: str = "",
    code_caption: str = "Your verification code",
    details: list[tuple[str, str]] | None = None,
    items: list[tuple[str, str, str]] | None = None,
    after: list[str] | tuple[str, ...] = (),
    button: tuple[str, str] | None = None,
    preheader: str = "",
    recipient: str = "",
    unsubscribe_url: str = "",
    footnote: str = "",
) -> str:
    """The complete HTML document for one email.

    ``paragraphs`` come before the code / details / list, ``after`` comes after
    them. ``preheader`` is the grey preview line inboxes show next to the subject.
    """
    site = settings.SITE_URL
    parts: list[str] = []
    if greeting:
        parts.append(_p(greeting))
    parts += [_p(t) for t in paragraphs]
    if code:
        parts.append(_code_box(code, code_caption))
    if details:
        parts.append(_details(details))
    if items:
        parts.append(_items(items))
    parts += [_p(t) for t in after]
    if button:
        parts.append(_button(*button))
    if footnote:
        parts.append(
            f'<p style="margin:0;font-size:13px;line-height:20px;color:{MUTED}">{escape(footnote)}</p>'
        )

    why = (
        f"This email was sent to {escape(recipient)}." if recipient else "This email was sent by Vaasi."
    )
    unsub = (
        f' You can <a href="{escape(unsubscribe_url)}" style="color:{MUTED};text-decoration:underline">'
        "unsubscribe</a> from reminders and new-release emails at any time."
        if unsubscribe_url
        else ""
    )
    pre = (
        f'<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all">'
        f"{escape(preheader)}{'&zwnj;&nbsp;' * 40}</div>"
        if preheader
        else ""
    )
    return (
        "<!DOCTYPE html>"
        '<html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">'
        f"<title>{escape(heading)}</title></head>"
        f'<body style="margin:0;padding:0;background:{BG};-webkit-text-size-adjust:100%">{pre}'
        f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="{BG}" style="background:{BG}">'
        '<tr><td align="center" style="padding:28px 12px">'
        f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
        f"style=\"max-width:600px;font-family:{FONT}\">"
        # Card
        '<tr><td style="background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e3e0f2">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">'
        f'<tr><td height="5" style="height:5px;line-height:5px;font-size:5px;background:{ACCENT};'
        'background-image:linear-gradient(90deg,#4c1d95,#7c3aed,#c026d3)">&nbsp;</td></tr>'
        '<tr><td align="center" style="padding:30px 32px 6px">'
        f'<a href="{escape(site)}"><img src="cid:{LOGO_CID}" width="240" alt="Vaasi · Read. Listen. Watch. Repeat." '
        'style="display:block;width:240px;max-width:100%;height:auto;border:0"></a></td></tr>'
        f'<tr><td style="padding:18px 36px 34px">'
        f'<h1 style="margin:0 0 18px;font-size:24px;line-height:32px;font-weight:800;color:{INK}">{escape(heading)}</h1>'
        f'{"".join(parts)}'
        "</td></tr></table></td></tr>"
        # Footer
        f'<tr><td align="center" style="padding:20px 20px 4px;font-size:12px;line-height:19px;color:{MUTED}">'
        f"{why}{unsub}<br>"
        f'<a href="{escape(site)}" style="color:{MUTED};text-decoration:underline">Vaasi</a> &middot; '
        f'<a href="{escape(site)}/contact" style="color:{MUTED};text-decoration:underline">Help &amp; contact</a> &middot; '
        f'<a href="{escape(site)}/privacy" style="color:{MUTED};text-decoration:underline">Privacy</a>'
        "</td></tr>"
        "</table></td></tr></table></body></html>"
    )


def text_to_email(text: str, *, username: str = "") -> tuple[str, list[str]]:
    """Split a plain-text notice into (greeting, paragraphs) for the layout.

    A leading ``Hi <name>,`` line becomes the greeting; blank lines separate
    paragraphs. Lets the many one-off notices share the layout without each one
    being rewritten as HTML.
    """
    blocks = [b.strip() for b in text.strip().split("\n\n") if b.strip()]
    greeting = ""
    if blocks and blocks[0].lower().startswith("hi ") and blocks[0].rstrip().endswith(","):
        greeting = blocks.pop(0)
    return greeting, blocks
