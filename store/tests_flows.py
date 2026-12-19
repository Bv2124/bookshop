"""Tests for the signup-verification, payment-safety and account-hardening
changes (the "screen by screen" review):

* signup needs an emailed code before it signs you in; login enforces it too;
* checkout fails closed — no keys + DEBUG off means "unavailable", never free;
* full refunds withdraw access; a receipt is mailed once per settled payment;
* signed-in secret-checking endpoints are rate limited / locked out;
* logging in on a second device no longer signs the first one out.
"""
import re
from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.core import mail
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.authtoken.models import Token

from . import commerce, emails, payments
from .models import (
    Collection,
    CollectionItem,
    CollectionPurchase,
    EmailVerification,
    Payment,
    Purchase,
)
from .tests import BaseAPITest

User = get_user_model()

PASSWORD = "Str0ngPass!42"


def code_from_outbox(index=-1) -> str:
    match = re.search(r"code is: (\d{6})", mail.outbox[index].body)
    assert match, mail.outbox[index].body
    return match.group(1)


def sign_up(client, username="newbie", email="newbie@example.com"):
    return client.post(
        "/api/auth/register/",
        {"username": username, "email": email, "password": PASSWORD},
        format="json",
    )


class SignupVerificationTests(BaseAPITest):
    def test_register_issues_no_token_and_mails_a_code(self):
        r = sign_up(self.client)
        self.assertEqual(r.status_code, status.HTTP_201_CREATED)
        self.assertNotIn("token", r.data)
        self.assertTrue(r.data["verification_required"])
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(Token.objects.filter(user__username="newbie").count(), 0)

    def test_cannot_log_in_before_verifying(self):
        sign_up(self.client)
        r = self.client.post(
            "/api/auth/login/", {"username": "newbie", "password": PASSWORD}, format="json"
        )
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(r.data["code"], "email_not_verified")
        self.assertNotIn("token", r.data)

    def test_wrong_code_is_rejected_and_right_code_signs_in(self):
        sign_up(self.client)
        bad = self.client.post(
            "/api/auth/email/confirm/",
            {"username": "newbie", "code": "000000"},
            format="json",
        )
        self.assertEqual(bad.status_code, status.HTTP_400_BAD_REQUEST)

        ok = self.client.post(
            "/api/auth/email/confirm/",
            {"username": "newbie", "code": code_from_outbox()},
            format="json",
        )
        self.assertEqual(ok.status_code, status.HTTP_200_OK)
        self.assertTrue(ok.data["token"])
        self.assertTrue(ok.data["user"]["email_verified"])

        again = self.client.post(
            "/api/auth/login/", {"username": "newbie", "password": PASSWORD}, format="json"
        )
        self.assertEqual(again.status_code, status.HTTP_200_OK)

    def test_confirm_for_unknown_user_is_a_plain_400(self):
        r = self.client.post(
            "/api/auth/email/confirm/",
            {"username": "ghost", "code": "123456"},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)

    def test_resend_is_generic_and_only_mails_real_unverified_accounts(self):
        ghost = self.client.post(
            "/api/auth/email/resend/", {"username": "ghost"}, format="json"
        )
        self.assertEqual(ghost.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 0)

        sign_up(self.client)
        with override_settings(OTP_RESEND_SECONDS=0):
            real = self.client.post(
                "/api/auth/email/resend/", {"username": "newbie"}, format="json"
            )
        self.assertEqual(real.status_code, status.HTTP_200_OK)
        self.assertEqual(real.data, ghost.data)  # indistinguishable
        self.assertEqual(len(mail.outbox), 2)

    def test_existing_unverified_member_is_asked_to_verify_at_login(self):
        User.objects.create_user("legacy", "legacy@example.com", "legacypass123!")
        r = self.client.post(
            "/api/auth/login/",
            {"username": "legacy", "password": "legacypass123!"},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(len(mail.outbox), 1)  # a code went out automatically

    def test_staff_and_addressless_accounts_are_exempt(self):
        User.objects.create_user("boss", "boss@example.com", "bosspass123!", is_staff=True)
        r = self.client.post(
            "/api/auth/login/",
            {"username": "boss", "password": "bosspass123!"},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        # alice has no address at all (see BaseAPITest) -> nothing to verify.
        r = self.client.post(
            "/api/auth/login/",
            {"username": "alice", "password": "alicepass123!"},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK)

    def test_unverified_user_with_a_stale_token_cannot_buy(self):
        user = User.objects.create_user("stale", "stale@example.com", "stalepass123!")
        self.auth(user)
        r = self.client.post(
            "/api/payments/checkout/",
            {"item_type": "book", "book_id": self.book.id},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(r.data["code"], "email_not_verified")

    def test_changing_the_address_requires_verifying_again(self):
        user = User.objects.create_user("mover", "old@example.com", "moverpass123!")
        EmailVerification.objects.create(user=user, email="old@example.com")
        user.email = "new@example.com"
        user.save()
        r = self.client.post(
            "/api/auth/login/",
            {"username": "mover", "password": "moverpass123!"},
            format="json",
        )
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)


class FailClosedCheckoutTests(BaseAPITest):
    """No keys and DEBUG off (a production deploy that forgot its keys) must
    never hand out content."""

    def checkout(self):
        self.auth(self.alice)
        return self.client.post(
            "/api/payments/checkout/",
            {"item_type": "book", "book_id": self.book.id},
            format="json",
        )

    def test_dev_checkout_is_off_by_default_outside_debug(self):
        self.assertFalse(payments.gateway_configured())
        self.assertFalse(payments.dev_checkout_allowed())
        self.assertEqual(payments.mode(), "unavailable")

    def test_checkout_reports_unavailable_instead_of_granting(self):
        r = self.checkout()
        self.assertEqual(r.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertFalse(Purchase.objects.filter(user=self.alice).exists())

    def test_dev_verify_is_refused_even_for_a_hand_made_request(self):
        r = self.client.post(
            "/api/payments/verify/", {"order_id": "order_dev123", "dev": True}, format="json"
        )
        self.assertIn(r.status_code, (401, 403, 404))

    @override_settings(DEBUG=True)
    def test_debug_enables_dev_checkout_when_no_keys(self):
        self.assertEqual(payments.mode(), "dev")

    @override_settings(DEBUG=True, RAZORPAY_KEY_ID="k", RAZORPAY_KEY_SECRET="s")
    def test_real_keys_always_win_over_debug(self):
        self.assertEqual(payments.mode(), "live")
        self.assertFalse(payments.dev_checkout_allowed())

    @override_settings(PAYMENTS_DEV_CHECKOUT=True)
    def test_explicit_opt_in_still_works(self):
        self.assertEqual(payments.mode(), "dev")
        r = self.checkout()
        self.assertEqual(r.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r.data["provider"], "dev")

    def test_config_endpoint_is_public(self):
        r = self.client.get("/api/payments/config/")
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.assertEqual(r.data["mode"], "unavailable")


@override_settings(PAYMENTS_DEV_CHECKOUT=True)
class ReceiptAndRefundTests(BaseAPITest):
    def pay_for_book(self, user):
        self.auth(user)
        co = self.client.post(
            "/api/payments/checkout/",
            {"item_type": "book", "book_id": self.book.id},
            format="json",
        )
        self.client.post(
            "/api/payments/verify/", {"order_id": co.data["order_id"], "dev": True}, format="json"
        )
        return Payment.objects.get(gateway_order_id=co.data["order_id"])

    def test_receipt_is_mailed_once(self):
        User.objects.filter(pk=self.alice.pk).update(email="alice@example.com")
        EmailVerification.objects.create(user=self.alice, email="alice@example.com")
        payment = self.pay_for_book(self.alice)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn(payment.gateway_order_id, mail.outbox[0].body)
        self.assertIn("TEST purchase", mail.outbox[0].body)
        # Re-verifying (or a webhook) must not send a second one.
        commerce.complete_payment(payment)
        self.assertEqual(len(mail.outbox), 1)

    def test_full_refund_revokes_access(self):
        payment = self.pay_for_book(self.alice)
        self.assertTrue(Purchase.objects.filter(user=self.alice, book=self.book).exists())
        commerce.mark_refunded(payment, refunded_paise=payments.to_paise(payment.amount))
        payment.refresh_from_db()
        self.assertEqual(payment.status, Payment.Status.REFUNDED)
        self.assertFalse(Purchase.objects.filter(user=self.alice, book=self.book).exists())

    def test_partial_refund_keeps_access_and_stays_paid(self):
        payment = self.pay_for_book(self.alice)
        commerce.mark_refunded(payment, refunded_paise=100)
        payment.refresh_from_db()
        self.assertEqual(payment.status, Payment.Status.PAID)
        self.assertTrue(Purchase.objects.filter(user=self.alice, book=self.book).exists())

    @override_settings(REFUND_REVOKES_ACCESS=False)
    def test_revocation_can_be_switched_off(self):
        payment = self.pay_for_book(self.alice)
        commerce.mark_refunded(payment, refunded_paise=payments.to_paise(payment.amount))
        payment.refresh_from_db()
        self.assertEqual(payment.status, Payment.Status.REFUNDED)
        self.assertTrue(Purchase.objects.filter(user=self.alice, book=self.book).exists())

    def test_refunded_collection_purchase_is_withdrawn(self):
        shelf = Collection.objects.create(title="Shelf", price="20.00", is_published=True)
        CollectionItem.objects.create(collection=shelf, book=self.book, position=0)
        self.auth(self.alice)
        co = self.client.post(
            "/api/payments/checkout/",
            {"item_type": "collection", "collection_slug": shelf.slug},
            format="json",
        )
        self.client.post(
            "/api/payments/verify/", {"order_id": co.data["order_id"], "dev": True}, format="json"
        )
        payment = Payment.objects.get(gateway_order_id=co.data["order_id"])
        self.assertTrue(CollectionPurchase.objects.filter(user=self.alice).exists())
        commerce.mark_refunded(payment, refunded_paise=payments.to_paise(payment.amount))
        self.assertFalse(CollectionPurchase.objects.filter(user=self.alice).exists())


class OrderHistoryTests(BaseAPITest):
    def test_stale_created_payments_are_closed_and_slug_is_exposed(self):
        shelf = Collection.objects.create(title="Shelf", price="20.00", is_published=True)
        old = Payment.objects.create(
            user=self.alice, kind=Payment.Kind.COLLECTION, collection=shelf, amount="20.00",
            gateway=Payment.Gateway.RAZORPAY, gateway_order_id="order_old",
        )
        Payment.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(hours=30))
        fresh = Payment.objects.create(
            user=self.alice, kind=Payment.Kind.BOOK, book=self.book, amount="9.99",
            gateway=Payment.Gateway.RAZORPAY, gateway_order_id="order_new",
        )
        self.auth(self.alice)
        r = self.client.get("/api/payments/")
        by_order = {p["gateway_order_id"]: p for p in r.data["results"]}
        self.assertEqual(by_order["order_old"]["status"], "failed")
        self.assertEqual(by_order["order_old"]["collection_slug"], shelf.slug)
        self.assertEqual(by_order["order_new"]["status"], "created")
        self.assertIsNone(by_order["order_new"]["collection_slug"])
        fresh.refresh_from_db()
        self.assertEqual(fresh.status, Payment.Status.CREATED)


class AccountHardeningTests(BaseAPITest):
    def test_wrong_current_password_locks_the_endpoint(self):
        self.auth(self.alice)
        with override_settings(LOGIN_MAX_FAILURES=3):
            codes = [
                self.client.post(
                    "/api/auth/password/change/",
                    {"current_password": f"nope{i}", "new_password": "Br4ndNew!pass9"},
                    format="json",
                ).status_code
                for i in range(5)
            ]
            self.assertEqual(codes[:3], [400, 400, 400])
            self.assertEqual(codes[3:], [429, 429])
            # Even the right current password is refused while locked.
            r = self.client.post(
                "/api/auth/password/change/",
                {"current_password": "alicepass123!", "new_password": "Br4ndNew!pass9"},
                format="json",
            )
            self.assertEqual(r.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_signed_in_secret_endpoints_are_rate_limited(self):
        """AnonRateThrottle skips authenticated users; ours must not."""
        self.auth(self.alice)
        codes = [
            self.client.post("/api/auth/email/verify/", {"code": "123456"}, format="json").status_code
            for _ in range(14)
        ]
        self.assertIn(429, codes)

    def test_second_login_keeps_the_first_device_signed_in(self):
        def login():
            return self.client.post(
                "/api/auth/login/",
                {"username": "alice", "password": "alicepass123!"},
                format="json",
            ).data["token"]

        first, second = login(), login()
        self.assertEqual(first, second)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {first}")
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 200)

    def test_admin_user_list_reports_verification(self):
        EmailVerification.objects.create(user=self.bob, email="bob@example.com")
        User.objects.filter(pk=self.bob.pk).update(email="bob@example.com")
        self.auth(self.staff)
        r = self.client.get("/api/admin/users/")
        by_name = {u["username"]: u for u in r.data["results"]}
        self.assertTrue(by_name["bob"]["email_verified"])
        self.assertFalse(by_name["alice"]["email_verified"])


class AbandonedSignupTests(BaseAPITest):
    def test_mistyped_address_can_be_fixed_by_signing_up_again(self):
        sign_up(self.client, "typo", "wrong@exmaple.com")
        r = sign_up(self.client, "typo", "right@example.com")
        self.assertEqual(r.status_code, status.HTTP_201_CREATED)
        self.assertEqual(User.objects.filter(username="typo").count(), 1)
        self.assertEqual(User.objects.get(username="typo").email, "right@example.com")

    def test_stranger_cannot_squat_an_address_the_owner_then_wants(self):
        sign_up(self.client, "squatter", "victim@example.com")
        r = sign_up(self.client, "realowner", "victim@example.com")
        self.assertEqual(r.status_code, status.HTTP_201_CREATED)
        self.assertFalse(User.objects.filter(username="squatter").exists())

    def test_verified_accounts_are_never_reclaimed(self):
        sign_up(self.client, "settled", "settled@example.com")
        self.client.post(
            "/api/auth/email/confirm/",
            {"username": "settled", "code": code_from_outbox()},
            format="json",
        )
        for username, email in (("settled", "other@example.com"), ("other", "settled@example.com")):
            r = sign_up(self.client, username, email)
            self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertTrue(User.objects.filter(username="settled").exists())

    def test_established_members_and_staff_are_never_reclaimed(self):
        # alice/bob/admin exist without a pending signup code: untouchable.
        for username in ("alice", "bob", "admin"):
            r = sign_up(self.client, username, f"{username}-new@example.com")
            self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST, username)

    def test_signed_in_or_old_pending_accounts_are_not_reclaimed(self):
        sign_up(self.client, "pending", "pending@example.com")
        # Old enough that the window has passed.
        User.objects.filter(username="pending").update(
            date_joined=timezone.now() - timedelta(hours=72)
        )
        r = sign_up(self.client, "pending", "pending2@example.com")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        # Has a token (signed in at some point): also safe.
        sign_up(self.client, "holder", "holder@example.com")
        Token.objects.create(user=User.objects.get(username="holder"))
        r = sign_up(self.client, "holder", "holder2@example.com")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)


class GrandfatherMigrationTests(BaseAPITest):
    """0010 keeps pre-existing accounts working without letting a pending
    new-flow signup skip its code."""

    @staticmethod
    def run_migration():
        import importlib

        from django.apps import apps

        mod = importlib.import_module("store.migrations.0010_grandfather_verified_emails")
        mod.grandfather_existing_users(apps, None)

    def make(self, name, email="x@example.com", **kw):
        return User.objects.create_user(name, email=email, password=PASSWORD, **kw)

    def test_existing_account_with_email_can_log_in_afterwards(self):
        legacy = self.make("legacy", "legacy@example.com")
        self.assertTrue(emails.requires_verification(legacy))
        self.run_migration()
        legacy = User.objects.get(pk=legacy.pk)  # drop the cached "no record"
        self.assertFalse(emails.requires_verification(legacy))
        r = self.client.post(
            "/api/auth/login/", {"username": "legacy", "password": PASSWORD}, format="json"
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.assertIn("token", r.data)

    def test_pending_new_flow_signup_is_not_grandfathered(self):
        sign_up(self.client)  # no token, signup code waiting
        self.run_migration()
        self.assertTrue(emails.requires_verification(User.objects.get(username="newbie")))

    def test_skips_staff_no_email_and_existing_records(self):
        no_email = self.make("noemail", "")
        done = self.make("done", "done@example.com")
        EmailVerification.objects.create(user=done, email="done@example.com")
        before = EmailVerification.objects.count()
        self.run_migration()
        self.assertFalse(EmailVerification.objects.filter(user=no_email).exists())
        # alice/bob/admin from setUp have no email; staff is never gated either
        self.assertEqual(EmailVerification.objects.count(), before)

    def test_is_idempotent_and_keeps_the_address_it_saw(self):
        legacy = self.make("legacy", "legacy@example.com")
        self.run_migration()
        self.run_migration()
        self.assertEqual(EmailVerification.objects.filter(user=legacy).count(), 1)
        User.objects.filter(pk=legacy.pk).update(email="changed@example.com")
        legacy.refresh_from_db()
        # Changing the address afterwards still invalidates the claim.
        self.assertTrue(emails.requires_verification(legacy))
