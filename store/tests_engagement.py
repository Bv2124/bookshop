"""Engagement emails (abandoned checkout / continue reading / new-release digest),
unsubscribe links and the marketing opt-in preference."""
import io
import re
from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone

from . import emails, engagement
from .models import (
    Book,
    Category,
    Collection,
    EmailVerification,
    Payment,
    Purchase,
    ReadingProgress,
    UserProfile,
    profile_for,
)
from .tests import BaseAPITest

User = get_user_model()
UNSUB = re.compile(r"https?://\S+/api/unsubscribe/\?token=[^\s\"<]+")


@override_settings(API_PUBLIC_URL="https://api.test", SITE_URL="https://shop.test")
class EngagementBase(BaseAPITest):
    def setUp(self):
        super().setUp()
        self.carol = self.verified("carol")
        self.dave = self.verified("dave")
        mail.outbox.clear()

    def verified(self, name):
        u = User.objects.create_user(name, email=f"{name}@example.com", password="x" * 12)
        EmailVerification.objects.create(user=u, email=u.email)
        return u

    def make_book(self, title, price="10.00", **kw):
        kw.setdefault("is_published", True)
        kw.setdefault("published", date.today())
        return Book.objects.create(title=title, price=price, author=self.author, **kw)

    def abandon(self, user, book, hours_ago=3, **kw):
        pay = Payment.objects.create(
            user=user, kind="book", book=book, amount=book.price, gateway="razorpay",
            gateway_order_id=f"order_{Payment.objects.count()}", status="created", **kw,
        )
        Payment.objects.filter(pk=pay.pk).update(created_at=timezone.now() - timedelta(hours=hours_ago))
        return pay

    def run_cmd(self, *args):
        out = io.StringIO()
        call_command("send_engagement_emails", *args, stdout=out)
        return out.getvalue()

    def recipients(self):
        return sorted(m.to[0] for m in mail.outbox)


class AbandonedCheckoutTests(EngagementBase):
    def test_reminds_once_and_records_it(self):
        pay = self.abandon(self.carol, self.book)
        self.run_cmd("--kind", "abandoned")
        self.assertEqual(self.recipients(), ["carol@example.com"])
        msg = mail.outbox[0]
        self.assertIn("Owned Title", msg.subject)
        self.assertIn("https://shop.test/books/", msg.body)
        self.assertTrue(UNSUB.search(msg.body))
        self.assertTrue(any(mt == "text/html" for _, mt in msg.alternatives))
        self.assertIn("List-Unsubscribe", msg.extra_headers)
        pay.refresh_from_db()
        self.assertIsNotNone(pay.reminder_sent_at)
        self.assertIsNotNone(profile_for(self.carol).last_engagement_email_at)
        # a second run (even after the 3-day gap) never reminds about the same payment
        UserProfile.objects.update(last_engagement_email_at=timezone.now() - timedelta(days=5))
        self.run_cmd("--kind", "abandoned")
        self.assertEqual(len(mail.outbox), 1)

    def test_only_payments_one_to_forty_eight_hours_old(self):
        self.abandon(self.carol, self.book, hours_ago=0.5)
        self.abandon(self.dave, self.book, hours_ago=60)
        self.run_cmd("--kind", "abandoned")
        self.assertEqual(len(mail.outbox), 0)

    def test_skips_owned_unpublished_paid_and_failed(self):
        owned = self.abandon(self.carol, self.book)
        Purchase.objects.create(user=self.carol, book=self.book, price_paid="1.00")
        gone = self.make_book("Gone", is_published=False)
        self.abandon(self.dave, gone)
        paid = self.make_book("Paid")
        erin = self.verified("erin")
        p = self.abandon(erin, paid)
        Payment.objects.filter(pk=p.pk).update(status="paid")
        frank = self.verified("frank")
        q = self.abandon(frank, paid)
        Payment.objects.filter(pk=q.pk).update(status="failed", error_message="Card declined")
        self.run_cmd("--kind", "abandoned")
        self.assertEqual(len(mail.outbox), 0)
        self.assertIsNone(owned.reminder_sent_at)

    def test_stale_expired_rows_still_count(self):
        pay = self.abandon(self.carol, self.book, hours_ago=30)
        Payment.objects.filter(pk=pay.pk).update(
            status="failed", error_message=engagement.EXPIRED_MESSAGE
        )
        self.run_cmd("--kind", "abandoned")
        self.assertEqual(self.recipients(), ["carol@example.com"])

    def test_collection_checkout_links_to_the_collection(self):
        col = Collection.objects.create(title="Bundle", price="50.00")
        pay = Payment.objects.create(
            user=self.carol, kind="collection", collection=col, amount="50.00", gateway="razorpay",
            gateway_order_id="order_c", status="created",
        )
        Payment.objects.filter(pk=pay.pk).update(created_at=timezone.now() - timedelta(hours=5))
        self.run_cmd("--kind", "abandoned")
        self.assertIn("https://shop.test/collections/bundle", mail.outbox[0].body)

    def test_several_abandoned_payments_mean_one_email(self):
        a = self.abandon(self.carol, self.book)
        b = self.abandon(self.carol, self.make_book("Other"), hours_ago=5)
        self.run_cmd("--kind", "abandoned")
        self.assertEqual(len(mail.outbox), 1)
        for p in (a, b):
            p.refresh_from_db()
            self.assertIsNotNone(p.reminder_sent_at)


class ContinueReadingTests(EngagementBase):
    def progress(self, user, book, days_ago, percent=40):
        p = ReadingProgress.objects.create(user=user, book=book, percent=percent)
        ReadingProgress.objects.filter(pk=p.pk).update(updated_at=timezone.now() - timedelta(days=days_ago))
        return p

    def own(self, user, book):
        Purchase.objects.create(user=user, book=book, price_paid="1.00")

    def test_started_but_unfinished_seven_to_thirty_days_ago(self):
        self.own(self.carol, self.book)
        self.progress(self.carol, self.book, 10)
        self.run_cmd("--kind", "continue")
        self.assertEqual(self.recipients(), ["carol@example.com"])
        self.assertIn("40%", mail.outbox[0].body)
        self.assertIn("Continue Owned Title", mail.outbox[0].subject)

    def test_too_recent_too_old_finished_or_never_started(self):
        for user, days, pct in ((self.carol, 3, 40), (self.dave, 45, 40)):
            self.own(user, self.book)
            self.progress(user, self.book, days, pct)
        erin = self.verified("erin")
        self.own(erin, self.book)
        self.progress(erin, self.book, 10, 100)
        frank = self.verified("frank")
        self.own(frank, self.book)
        self.progress(frank, self.book, 10, 0)
        self.run_cmd("--kind", "continue")
        self.assertEqual(len(mail.outbox), 0)

    def test_someone_reading_something_else_lately_is_left_alone(self):
        other = self.make_book("Other")
        for b in (self.book, other):
            self.own(self.carol, b)
        self.progress(self.carol, self.book, 12)
        self.progress(self.carol, other, 1)
        self.run_cmd("--kind", "continue")
        self.assertEqual(len(mail.outbox), 0)

    def test_picks_the_most_recent_unfinished_book(self):
        other = self.make_book("Newer Read")
        for b in (self.book, other):
            self.own(self.carol, b)
        self.progress(self.carol, self.book, 20)
        self.progress(self.carol, other, 9)
        self.run_cmd("--kind", "continue")
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("Newer Read", mail.outbox[0].subject)


class DigestTests(EngagementBase):
    def setUp(self):
        super().setUp()
        self.thr = Category.objects.create(name="Thriller")
        self.edu = Category.objects.create(name="Education")
        Book.objects.filter(pk=self.book.pk).update(published=date(2020, 1, 1))  # not new

    def test_new_books_in_categories_the_user_bought_from(self):
        bought = self.make_book("Old Thriller", category=self.thr, published=date(2022, 1, 1))
        Purchase.objects.create(user=self.carol, book=bought, price_paid="1.00")
        t1 = self.make_book("New Thriller", category=self.thr)
        self.make_book("New Edu", category=self.edu)
        self.run_cmd("--kind", "digest")
        carol_mail = next(m for m in mail.outbox if m.to == ["carol@example.com"])
        self.assertIn("New Thriller", carol_mail.body)
        self.assertNotIn("New Edu", carol_mail.body)
        self.assertIn(f"https://shop.test/books/{t1.id}", carol_mail.body)
        # dave never bought anything -> sees every new book
        dave_mail = next(m for m in mail.outbox if m.to == ["dave@example.com"])
        self.assertIn("New Thriller", dave_mail.body)
        self.assertIn("New Edu", dave_mail.body)

    def test_at_most_five_titles_and_never_ones_already_owned(self):
        for i in range(8):
            self.make_book(f"Fresh {i}")
        mine = self.make_book("Already Mine")
        Purchase.objects.create(user=self.carol, book=mine, price_paid="1.00")
        self.run_cmd("--kind", "digest")
        body = next(m for m in mail.outbox if m.to == ["carol@example.com"]).body
        self.assertEqual(len(re.findall(r"^- ", body, flags=re.M)), 5)
        self.assertNotIn("Already Mine", body)

    def test_nothing_new_means_no_email(self):
        self.run_cmd("--kind", "digest")
        self.assertEqual(len(mail.outbox), 0)
        self.make_book("Draft Only", is_published=False)
        self.make_book("Last Month", published=date.today() - timedelta(days=30))
        self.run_cmd("--kind", "digest")
        self.assertEqual(len(mail.outbox), 0)


class GlobalRulesTests(EngagementBase):
    def test_only_verified_opted_in_active_users(self):
        unverified = User.objects.create_user("uma", email="uma@example.com", password="x" * 12)
        optout = self.verified("olga")
        UserProfile.objects.create(user=optout, marketing_opt_in=False)
        stale_email = self.verified("stan")
        User.objects.filter(pk=stale_email.pk).update(email="changed@example.com")  # verified another address
        inactive = self.verified("ivy")
        User.objects.filter(pk=inactive.pk).update(is_active=False)
        for u in (unverified, optout, stale_email, inactive):
            self.abandon(u, self.book)
        self.abandon(self.carol, self.book)
        self.run_cmd("--kind", "abandoned")
        self.assertEqual(self.recipients(), ["carol@example.com"])

    def test_one_engagement_email_per_user_per_three_days(self):
        self.abandon(self.carol, self.book)
        self.make_book("Fresh")
        counts = engagement.run()
        self.assertEqual(counts, {"abandoned": 1, "continue": 0, "digest": 1})  # dave only got the digest
        carol_mails = [m for m in mail.outbox if m.to == ["carol@example.com"]]
        self.assertEqual(len(carol_mails), 1)
        self.assertIn("Owned Title", carol_mails[0].subject)  # abandoned beats digest
        mail.outbox.clear()
        engagement.run()
        self.assertEqual(len(mail.outbox), 0)  # nobody again inside the gap
        UserProfile.objects.update(last_engagement_email_at=timezone.now() - timedelta(days=4))
        engagement.run()
        self.assertEqual(len(mail.outbox), 2)  # gap over: the digest goes out again

    def test_dry_run_sends_nothing_and_changes_nothing(self):
        pay = self.abandon(self.carol, self.book)
        self.make_book("Fresh")
        out = self.run_cmd("--dry-run")
        self.assertEqual(len(mail.outbox), 0)
        self.assertIn("would email", out)
        self.assertIn("Would send: abandoned=1", out)
        pay.refresh_from_db()
        self.assertIsNone(pay.reminder_sent_at)
        self.assertFalse(UserProfile.objects.filter(last_engagement_email_at__isnull=False).exists())

    def test_limit(self):
        self.make_book("Fresh")
        self.run_cmd("--limit", "1")
        self.assertEqual(len(mail.outbox), 1)

    def test_kind_selects_which_emails_go(self):
        self.abandon(self.carol, self.book)
        self.make_book("Fresh")
        self.run_cmd("--kind", "digest")
        self.assertEqual(self.recipients(), ["carol@example.com", "dave@example.com"])
        self.assertTrue(all("New on Vaasi" in m.subject for m in mail.outbox))

    def test_transactional_mail_ignores_the_opt_out(self):
        UserProfile.objects.create(user=self.carol, marketing_opt_in=False)
        emails.send_signup_code(self.carol)
        emails.send_notice(self.carol, "Your payout", "Sent.")
        self.assertEqual(len(mail.outbox), 2)

    def test_claim_is_atomic(self):
        self.assertTrue(engagement.claim(self.carol))
        self.assertFalse(engagement.claim(self.carol))


class UnsubscribeTests(EngagementBase):
    def link(self):
        self.abandon(self.carol, self.book)
        self.run_cmd("--kind", "abandoned")
        return UNSUB.search(mail.outbox[0].body).group(0).replace("https://api.test", "")

    def test_link_unsubscribes_without_login_and_stops_future_mail(self):
        path = self.link()
        self.assertTrue(profile_for(self.carol).marketing_opt_in)
        r = self.client.get(path)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["unsubscribed"], True)
        self.assertFalse(UserProfile.objects.get(user=self.carol).marketing_opt_in)
        mail.outbox.clear()
        UserProfile.objects.update(last_engagement_email_at=None)
        self.abandon(self.carol, self.make_book("Another"), hours_ago=4)
        self.run_cmd("--kind", "abandoned")
        self.assertEqual(len(mail.outbox), 0)

    def test_browsers_get_a_simple_html_page(self):
        path = self.link()
        r = self.client.get(path, HTTP_ACCEPT="text/html,application/xhtml+xml")
        self.assertEqual(r.status_code, 200)
        self.assertIn("text/html", r["Content-Type"])
        self.assertIn("unsubscribed", r.content.decode().lower())

    def test_idempotent_and_bad_tokens_are_rejected(self):
        path = self.link()
        self.assertEqual(self.client.get(path).status_code, 200)
        self.assertEqual(self.client.get(path).status_code, 200)
        for bad in ("/api/unsubscribe/", "/api/unsubscribe/?token=junk", path[:-3] + "xyz"):
            r = self.client.get(bad)
            self.assertEqual(r.status_code, 400, bad)
            self.assertFalse(r.json()["unsubscribed"])
        self.assertTrue(UserProfile.objects.filter(user=self.dave).count() == 0)

    def test_token_cannot_be_used_for_another_user(self):
        from .feature_views import unsubscribe_token

        token = unsubscribe_token(self.carol)
        self.client.get(f"/api/unsubscribe/?token={token}")
        self.assertFalse(UserProfile.objects.get(user=self.carol).marketing_opt_in)
        self.assertFalse(UserProfile.objects.filter(user=self.dave).exists())


class AccountPreferenceTests(EngagementBase):
    def test_me_exposes_and_updates_marketing_opt_in(self):
        self.auth(self.carol)
        self.assertTrue(self.client.get("/api/auth/me/").data["marketing_opt_in"])
        r = self.client.patch("/api/auth/me/", {"marketing_opt_in": False}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.data["marketing_opt_in"])
        self.assertFalse(self.client.get("/api/auth/me/").data["marketing_opt_in"])
        r = self.client.patch("/api/auth/me/", {"marketing_opt_in": True}, format="json")
        self.assertTrue(r.data["marketing_opt_in"])

    def test_default_is_opted_in_and_login_reports_it(self):
        self.assertFalse(UserProfile.objects.filter(user=self.carol).exists())
        r = self.client.post("/api/auth/login/", {"username": "carol", "password": "x" * 12}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(r.data["user"]["marketing_opt_in"])

    def test_patch_needs_login_and_ignores_other_fields(self):
        self.assertEqual(self.client.patch("/api/auth/me/", {"marketing_opt_in": False}, format="json").status_code, 401)
        self.auth(self.carol)
        r = self.client.patch("/api/auth/me/", {"is_staff": True, "email": "x@y.z", "marketing_opt_in": "nope"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.client.patch("/api/auth/me/", {"is_staff": True}, format="json")
        self.carol.refresh_from_db()
        self.assertFalse(self.carol.is_staff)
        self.assertEqual(self.carol.email, "carol@example.com")
