"""Brevo HTTPS email backend (store/brevo_backend.py). The HTTP call is mocked."""
import io
import json
import urllib.error
from unittest import mock

from django.contrib.auth.models import User
from django.core import mail
from django.test import SimpleTestCase, TestCase, override_settings

from store import brevo_backend, emails
from store.system_views import email_summary, explain_mail_error

BREVO = "store.brevo_backend.BrevoEmailBackend"


class _Resp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _ok(*_args, **_kwargs):
    return _Resp(b'{"messageId": "<abc@smtp-relay.brevo.com>"}')


@override_settings(
    EMAIL_BACKEND=BREVO,
    BREVO_API_KEY="xkeysib-test",
    DEFAULT_FROM_EMAIL="vaasi.admin@gmail.com",
    EMAIL_FROM_NAME="Vaasi",
    SITE_URL="https://vaasi.example",
    EMAIL_LOGO_URL="",
    EMAIL_SEND_ASYNC=False,
)
class BrevoBackendTests(TestCase):
    def _send_signup(self):
        user = User.objects.create_user("reader", "reader@example.com", "pw-Long-enough-1")
        with mock.patch("store.brevo_backend.urllib.request.urlopen", side_effect=_ok) as urlopen:
            emails.send_signup_code(user)
        self.assertEqual(urlopen.call_count, 1)
        request = urlopen.call_args.args[0]
        return request, json.loads(request.data)

    def test_signup_code_is_posted_to_brevo(self):
        request, payload = self._send_signup()
        self.assertEqual(request.full_url, brevo_backend.API_URL)
        self.assertEqual(request.get_header("Api-key"), "xkeysib-test")
        self.assertEqual(payload["sender"], {"email": "vaasi.admin@gmail.com", "name": "Vaasi"})
        self.assertEqual(payload["to"], [{"email": "reader@example.com"}])
        self.assertEqual(payload["subject"], "Verify your Vaasi email address")
        self.assertRegex(payload["textContent"], r"verification code is: \d{6}")
        self.assertIn("Confirm your email address", payload["htmlContent"])

    def test_inline_logo_is_swapped_for_hosted_copy(self):
        _request, payload = self._send_signup()
        self.assertNotIn("cid:", payload["htmlContent"])
        self.assertIn("https://vaasi.example/email/vaasi-logo.png", payload["htmlContent"])
        self.assertNotIn("attachment", payload)

    def test_brevo_is_sent_in_background_thread_when_async(self):
        with self.settings(EMAIL_SEND_ASYNC=True):
            self.assertTrue(emails._send_async())

    def test_refusal_raises_brevo_error_with_status(self):
        err = urllib.error.HTTPError(
            brevo_backend.API_URL, 401, "Unauthorized", {},
            io.BytesIO(b'{"code": "unauthorized", "message": "Key not found"}'),
        )
        with mock.patch("store.brevo_backend.urllib.request.urlopen", side_effect=err):
            with self.assertRaises(brevo_backend.BrevoError) as ctx:
                emails.deliver_or_raise("a@example.com", "Hi", "Body")
        self.assertEqual(ctx.exception.status, 401)
        self.assertIn("API key", explain_mail_error(ctx.exception))

    def test_user_facing_send_swallows_brevo_failure(self):
        user = User.objects.create_user("reader", "reader@example.com", "pw-Long-enough-1")
        with mock.patch("store.brevo_backend.urllib.request.urlopen", side_effect=OSError("down")):
            emails.send_signup_code(user)  # must not raise
        self.assertEqual(len(mail.outbox), 0)

    def test_admin_summary_reports_brevo(self):
        summary = email_summary()
        self.assertEqual(summary["mode"], "brevo")
        self.assertTrue(summary["has_password"])
        self.assertNotIn("xkeysib", json.dumps(summary))


class BrevoPayloadTests(SimpleTestCase):
    @override_settings(DEFAULT_FROM_EMAIL="Vaasi Team <team@vaasi.example>", SITE_URL="https://x")
    def test_plain_text_message_with_cc_reply_to_and_attachment(self):
        msg = mail.EmailMessage(
            "Receipt", "Thanks!", to=["a@example.com"], cc=["Bee <b@example.com>"],
            reply_to=["help@vaasi.example"], headers={"List-Unsubscribe": "<https://x/u>"},
        )
        msg.attach("receipt.txt", "paid", "text/plain")
        payload = brevo_backend.build_payload(msg)
        self.assertEqual(payload["sender"], {"email": "team@vaasi.example", "name": "Vaasi Team"})
        self.assertEqual(payload["cc"], [{"email": "b@example.com", "name": "Bee"}])
        self.assertEqual(payload["replyTo"], {"email": "help@vaasi.example"})
        self.assertEqual(payload["textContent"], "Thanks!")
        self.assertNotIn("htmlContent", payload)
        self.assertEqual(payload["headers"], {"List-Unsubscribe": "<https://x/u>"})
        self.assertEqual(payload["attachment"], [{"name": "receipt.txt", "content": "cGFpZA=="}])
