"""Admin "System setup": the health check never leaks secrets, and the test-email
button sends for real (or explains why it can't) with the right permissions."""
import smtplib
from unittest import mock

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient, APITestCase

from . import system_views

User = get_user_model()
STATUS = "/api/admin/system-status/"
TEST = "/api/admin/system-status/test-email/"

SECRET = "SuperSecretAppPassw0rd"
SMTP = dict(
    EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend",
    EMAIL_HOST="smtp.gmail.com",
    EMAIL_PORT=587,
    EMAIL_HOST_USER="vaasi.admin@gmail.com",
    EMAIL_HOST_PASSWORD=SECRET,
    DEFAULT_FROM_EMAIL="Vaasi <vaasi.admin@gmail.com>",
)


class SystemSetupTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.staff = User.objects.create_user("staffer", "staff@example.com", "pw-Str0ng!42", is_staff=True)
        self.root = User.objects.create_user(
            "root", "root@example.com", "pw-Str0ng!42", is_staff=True, is_superuser=True
        )
        self.member = User.objects.create_user("member", "m@example.com", "pw-Str0ng!42")

    def as_(self, user):
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Token {Token.objects.get_or_create(user=user)[0].key}")
        return client

    # -- status ------------------------------------------------------------
    def test_members_and_anonymous_are_refused(self):
        self.assertEqual(APIClient().get(STATUS).status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(self.as_(self.member).get(STATUS).status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.as_(self.member).post(TEST, {}).status_code, status.HTTP_403_FORBIDDEN)

    @override_settings(**SMTP)
    def test_status_never_contains_a_secret(self):
        res = self.as_(self.staff).get(STATUS)
        self.assertEqual(res.status_code, 200)
        blob = res.content.decode()
        self.assertNotIn(SECRET, blob)
        self.assertNotIn("vaasi.admin@gmail.com", blob.split("from_address")[0])  # user is masked
        self.assertTrue(res.data["email"]["has_password"])
        self.assertEqual(res.data["email"]["user"], "va*********@gmail.com")

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.console.EmailBackend", DEBUG=False)
    def test_console_mail_in_production_is_an_error_with_a_fix(self):
        checks = {c["id"]: c for c in self.as_(self.staff).get(STATUS).data["checks"]}
        self.assertEqual(checks["email"]["status"], "error")
        self.assertIn("DJANGO_EMAIL_HOST", checks["email"]["fix"])

    @override_settings(**SMTP, DEBUG=False)
    def test_working_smtp_config_is_ok_and_placeholder_from_is_flagged(self):
        checks = {c["id"]: c for c in self.as_(self.staff).get(STATUS).data["checks"]}
        self.assertEqual(checks["email"]["status"], "ok")
        with override_settings(DEFAULT_FROM_EMAIL="you@gmail.com"):
            checks = {c["id"]: c for c in self.as_(self.staff).get(STATUS).data["checks"]}
        self.assertEqual(checks["email"]["status"], "warn")

    # -- test email --------------------------------------------------------
    def test_console_backend_explains_instead_of_pretending(self):
        with override_settings(EMAIL_BACKEND="django.core.mail.backends.console.EmailBackend"):
            res = self.as_(self.staff).post(TEST, {})
        self.assertFalse(res.data["ok"])
        self.assertIn("not configured", res.data["detail"])

    def test_sends_to_own_address_with_html_and_logo(self):
        with override_settings(DEFAULT_FROM_EMAIL="Vaasi <vaasi.admin@gmail.com>"):
            res = self.as_(self.staff).post(TEST, {})
        self.assertTrue(res.data["ok"])
        self.assertEqual(mail.outbox[0].to, ["staff@example.com"])
        self.assertEqual(mail.outbox[0].subject, "Vaasi test email")
        self.assertTrue(any(m == "text/html" for _, m in mail.outbox[0].alternatives))

    def test_staff_cannot_pick_another_recipient_but_superuser_can(self):
        res = self.as_(self.staff).post(TEST, {"to": "stranger@example.com"})
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(len(mail.outbox), 0)
        res = self.as_(self.root).post(TEST, {"to": "friend@example.com"})
        self.assertTrue(res.data["ok"])
        self.assertEqual(mail.outbox[0].to, ["friend@example.com"])

    def test_bad_recipient_is_a_400(self):
        res = self.as_(self.root).post(TEST, {"to": "not-an-email"})
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_smtp_failures_are_explained_without_leaking_server_text(self):
        cases = [
            (smtplib.SMTPAuthenticationError(535, b"5.7.8 secret-banner"), "app password"),
            (smtplib.SMTPServerDisconnected("Connection unexpectedly closed"), "pasted wrongly"),
            (ConnectionRefusedError("nope"), "Could not reach"),
            (smtplib.SMTPResponseException(550, b"mailbox banner"), "code 550"),
        ]
        for exc, expected in cases:
            with self.subTest(exc=type(exc).__name__), mock.patch.object(
                system_views.emails, "deliver_or_raise", side_effect=exc
            ), override_settings(**SMTP):
                res = self.as_(self.staff).post(TEST, {})
            self.assertFalse(res.data["ok"])
            self.assertIn(expected, res.data["detail"])
            self.assertNotIn("banner", res.data["detail"])
            self.assertNotIn(SECRET, res.content.decode())

    def test_test_email_is_rate_limited(self):
        client = self.as_(self.staff)
        codes = [client.post(TEST, {}).status_code for _ in range(12)]
        self.assertEqual(codes.count(status.HTTP_429_TOO_MANY_REQUESTS), 2)
