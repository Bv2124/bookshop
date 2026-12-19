"""The branded HTML emails: every message keeps its plain-text body (other tests
parse it) and gains an HTML alternative with the logo attached inline."""
from django.contrib.auth import get_user_model
from django.core import mail
from django.test import SimpleTestCase, TestCase, override_settings

from . import email_layout, emails

User = get_user_model()


def html_of(message) -> str:
    return next(body for body, mime in message.alternatives if mime == "text/html")


class LayoutTests(SimpleTestCase):
    def test_everything_dynamic_is_escaped(self):
        html = email_layout.render_email(
            heading="<b>Hi</b>",
            greeting="Hi <script>alert(1)</script>,",
            paragraphs=['Reason: "<img src=x onerror=alert(1)>"'],
            details=[("Item", "<i>Book</i>")],
            items=[("<u>T</u>", "<s>s</s>", 'https://x.test/?a="1"')],
            button=("Go", 'https://x.test/"><script>'),
            recipient="a<b>@x.test",
        )
        for raw in ("<script>", "<img src=x", "<i>Book</i>", "<u>T</u>", "<s>s</s>", "<b>Hi</b>"):
            self.assertNotIn(raw, html)
        self.assertIn("&lt;script&gt;", html)

    def test_code_box_and_preheader(self):
        html = email_layout.render_email(heading="H", code="123456", preheader="Your code is 123456")
        self.assertIn("1&nbsp;2&nbsp;3&nbsp;4&nbsp;5&nbsp;6", html)
        self.assertIn("Your code is 123456", html)
        self.assertIn("cid:" + email_layout.LOGO_CID, html)

    def test_text_to_email_splits_greeting_and_paragraphs(self):
        greeting, paras = email_layout.text_to_email("Hi Asha,\n\nFirst.\n\nSecond line\nstill second.\n")
        self.assertEqual(greeting, "Hi Asha,")
        self.assertEqual(paras, ["First.", "Second line\nstill second."])


@override_settings(SITE_URL="https://vaasi.test", EMAIL_SEND_ASYNC=False)
class SentEmailTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user("asha", "asha@example.com", "pw-Str0ng!42")
        mail.outbox.clear()

    def test_signup_code_has_html_with_the_same_code_and_inline_logo(self):
        emails.send_signup_code(self.user)
        msg = mail.outbox[0]
        code = msg.body.split("code is: ")[1][:6]
        html = html_of(msg)
        self.assertIn(code[0] + "&nbsp;" + code[1], html)
        self.assertIn("Hi asha,", html)
        self.assertIn("https://vaasi.test/verify-email", html)
        # The logo must sit inside multipart/related next to the HTML, as the real
        # MIME message the SMTP backend serialises (not just the outbox object).
        mime = msg.message()
        self.assertEqual(mime.get_content_type(), "multipart/alternative")
        related = [p for p in mime.iter_parts() if p.get_content_type() == "multipart/related"]
        self.assertEqual(len(related), 1)
        logos = [p for p in related[0].iter_parts() if p.get("Content-ID")]
        self.assertEqual(len(logos), 1)
        self.assertEqual(logos[0]["Content-ID"], f"<{email_layout.LOGO_CID}>")
        self.assertEqual(logos[0].get_content_type(), "image/png")
        mime.as_bytes()  # serialises without error

    def test_reset_code_has_html(self):
        emails.send_reset_code(self.user)
        self.assertIn("Reset your password", html_of(mail.outbox[0]))
        self.assertIn("password reset code is:", mail.outbox[0].body)

    def test_notice_gets_html_and_optional_button(self):
        emails.send_notice(self.user, "Your payout", "Hi asha,\n\nWe sent it.\n", cta=("View earnings", "/publisher/earnings"))
        html = html_of(mail.outbox[0])
        self.assertIn("We sent it.", html)
        self.assertIn("https://vaasi.test/publisher/earnings", html)
        self.assertEqual(mail.outbox[0].body, "Hi asha,\n\nWe sent it.\n")

    def test_missing_logo_file_still_sends(self):
        from unittest import mock

        with mock.patch.object(emails, "_LOGO_PATH", emails._LOGO_PATH.with_name("nope.png")):
            emails.send_signup_code(self.user)
        self.assertEqual(len(mail.outbox), 1)
        self.assertTrue(html_of(mail.outbox[0]))

    def test_logo_asset_is_small_enough_for_every_email(self):
        self.assertLess(emails._LOGO_PATH.stat().st_size, 40_000)
