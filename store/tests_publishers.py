"""Publisher marketplace: onboarding, book review, the earnings ledger, payouts,
permissions and reports."""
from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework import status

from . import commerce, payments, publishing
from .models import (
    Book,
    Collection,
    CollectionItem,
    EarningEntry,
    EmailVerification,
    Payment,
    Payout,
    Publisher,
)
from .tests import PDF_BYTES, BaseAPITest

User = get_user_model()

APPLY = {
    "display_name": "Acme Press",
    "bio": "We publish things.",
    "website": "https://acme.example",
    "payout_method": "upi",
    "payout_details": "acme@upi",
    "accept_terms": True,
}


class PublisherBase(BaseAPITest):
    def setUp(self):
        super().setUp()
        self.root = User.objects.create_user("root", password="rootpass123!", is_staff=True, is_superuser=True)
        self.pub_user = User.objects.create_user("pat", password="patpass123!")
        self.other_pub_user = User.objects.create_user("olly", password="ollypass123!")

    def make_publisher(self, user=None, name="Acme Press", status_=Publisher.Status.APPROVED, **kw):
        return Publisher.objects.create(
            user=user or self.pub_user, display_name=name, status=status_, **kw
        )

    def make_book(self, publisher, title="Pub Book", price="100.00", live=True, **kw):
        book = Book.objects.create(
            title=title, price=price, published=date(2024, 1, 1), author=self.author,
            publisher=publisher, is_published=live,
            review_status=Book.ReviewStatus.APPROVED if live else Book.ReviewStatus.DRAFT,
            **kw,
        )
        book.pdf_file.save("p.pdf", ContentFile(PDF_BYTES), save=True)
        return book

    def pay(self, user, book=None, collection=None, gateway=Payment.Gateway.RAZORPAY, amount=None):
        kind = Payment.Kind.BOOK if book else Payment.Kind.COLLECTION
        p = Payment.objects.create(
            user=user, kind=kind, book=book, collection=collection,
            amount=amount if amount is not None else (book.price if book else collection.price),
            gateway=gateway, gateway_order_id=f"order_{Payment.objects.count()}",
            status=Payment.Status.CREATED,
        )
        return commerce.complete_payment(p, gateway_payment_id="pay_x")


class ApplyTests(PublisherBase):
    def test_apply_creates_a_pending_profile(self):
        self.auth(self.pub_user)
        r = self.client.post("/api/publisher/apply/", APPLY, format="json")
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        self.assertEqual(r.data["status"], "pending")
        self.assertEqual(r.data["slug"], "acme-press")
        me = self.client.get("/api/auth/me/")
        self.assertEqual(me.data["publisher_status"], "pending")

    def test_must_accept_terms(self):
        self.auth(self.pub_user)
        r = self.client.post("/api/publisher/apply/", {**APPLY, "accept_terms": False}, format="json")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)

    def test_payout_method_needs_details(self):
        self.auth(self.pub_user)
        r = self.client.post(
            "/api/publisher/apply/", {**APPLY, "payout_details": ""}, format="json"
        )
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)

    def test_cannot_apply_twice_but_rejected_can_retry(self):
        self.auth(self.pub_user)
        self.client.post("/api/publisher/apply/", APPLY, format="json")
        again = self.client.post("/api/publisher/apply/", APPLY, format="json")
        self.assertEqual(again.status_code, status.HTTP_400_BAD_REQUEST)

        Publisher.objects.filter(user=self.pub_user).update(
            status=Publisher.Status.REJECTED, status_note="Add a website"
        )
        retry = self.client.post("/api/publisher/apply/", APPLY, format="json")
        self.assertEqual(retry.status_code, status.HTTP_201_CREATED)
        self.assertEqual(retry.data["status"], "pending")
        self.assertEqual(retry.data["status_note"], "")
        self.assertEqual(Publisher.objects.filter(user=self.pub_user).count(), 1)

    def test_unverified_email_cannot_apply(self):
        User.objects.filter(pk=self.pub_user.pk).update(email="pat@example.com")
        self.auth(self.pub_user)
        r = self.client.post("/api/publisher/apply/", APPLY, format="json")
        self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(r.data["code"], "email_not_verified")
        EmailVerification.objects.create(user=self.pub_user, email="pat@example.com")
        self.assertEqual(
            self.client.post("/api/publisher/apply/", APPLY, format="json").status_code,
            status.HTTP_201_CREATED,
        )

    def test_anonymous_cannot_apply(self):
        r = self.client.post("/api/publisher/apply/", APPLY, format="json")
        self.assertIn(r.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))

    def test_me_is_404_until_applied(self):
        self.auth(self.pub_user)
        self.assertEqual(self.client.get("/api/publisher/me/").status_code, 404)

    def test_slug_is_unique(self):
        self.make_publisher(self.other_pub_user, name="Acme Press")
        self.auth(self.pub_user)
        r = self.client.post("/api/publisher/apply/", APPLY, format="json")
        self.assertEqual(r.data["slug"], "acme-press-2")


class AdminDecisionTests(PublisherBase):
    def apply(self):
        self.auth(self.pub_user)
        r = self.client.post("/api/publisher/apply/", APPLY, format="json")
        self.logout()
        return r.data["id"]

    def test_pending_publisher_cannot_use_publisher_endpoints(self):
        self.apply()
        self.auth(self.pub_user)
        for url in ("/api/publisher/books/", "/api/publisher/summary/", "/api/publisher/earnings/"):
            r = self.client.get(url)
            self.assertEqual(r.status_code, status.HTTP_403_FORBIDDEN, url)
            self.assertEqual(r.data["code"], "not_publisher")

    def test_staff_approves_and_publisher_is_emailed(self):
        pid = self.apply()
        User.objects.filter(pk=self.pub_user.pk).update(email="pat@example.com")
        self.auth(self.staff)
        r = self.client.post(f"/api/admin/publishers/{pid}/approve/")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "approved")
        self.assertEqual(len(mail.outbox), 1)
        self.auth(self.pub_user)
        self.assertEqual(self.client.get("/api/publisher/summary/").status_code, 200)

    def test_reject_needs_a_reason(self):
        pid = self.apply()
        self.auth(self.staff)
        self.assertEqual(
            self.client.post(f"/api/admin/publishers/{pid}/reject/", {}, format="json").status_code, 400
        )
        r = self.client.post(f"/api/admin/publishers/{pid}/reject/", {"reason": "Need ID"}, format="json")
        self.assertEqual(r.data["status"], "rejected")
        self.assertEqual(r.data["status_note"], "Need ID")

    def test_suspend_takes_books_offline_and_reinstate_keeps_them_off(self):
        p = self.make_publisher()
        book = self.make_book(p)
        self.auth(self.staff)
        r = self.client.post(f"/api/admin/publishers/{p.id}/suspend/", {"reason": "Fraud"}, format="json")
        self.assertEqual(r.status_code, 200)
        book.refresh_from_db()
        self.assertFalse(book.is_published)
        self.logout()
        self.assertEqual(self.client.get(f"/api/books/{book.id}/").status_code, 404)
        self.auth(self.staff)
        self.client.post(f"/api/admin/publishers/{p.id}/reinstate/")
        book.refresh_from_db()
        self.assertFalse(book.is_published)  # publisher must republish deliberately

    def test_regular_users_cannot_use_admin_endpoints(self):
        p = self.make_publisher()
        self.auth(self.alice)
        self.assertEqual(self.client.get("/api/admin/publishers/").status_code, 403)
        self.assertEqual(self.client.post(f"/api/admin/publishers/{p.id}/approve/").status_code, 403)
        self.assertEqual(self.client.get("/api/admin/book-submissions/").status_code, 403)
        self.assertEqual(self.client.get("/api/admin/reports/publishers/").status_code, 403)

    def test_list_filters_and_shape(self):
        self.make_publisher()
        self.make_publisher(self.other_pub_user, "Olly", Publisher.Status.PENDING)
        self.auth(self.staff)
        r = self.client.get("/api/admin/publishers/?status=pending")
        self.assertEqual(r.data["count"], 1)
        row = r.data["results"][0]
        self.assertEqual(row["display_name"], "Olly")
        self.assertEqual(row["balance"], "0.00")
        self.assertEqual(row["user"]["username"], "olly")

    def test_only_superuser_may_set_commission(self):
        p = self.make_publisher()
        self.auth(self.staff)
        r = self.client.patch(f"/api/admin/publishers/{p.id}/", {"commission_override": "10"}, format="json")
        self.assertEqual(r.status_code, 403)
        ok = self.client.patch(f"/api/admin/publishers/{p.id}/", {"admin_note": "VIP"}, format="json")
        self.assertEqual(ok.status_code, 200)
        self.auth(self.root)
        r = self.client.patch(f"/api/admin/publishers/{p.id}/", {"commission_override": "10"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["commission_percent"], "10.00")
        r = self.client.patch(f"/api/admin/publishers/{p.id}/", {"commission_override": None}, format="json")
        self.assertEqual(r.data["commission_percent"], "20.00")
        bad = self.client.patch(f"/api/admin/publishers/{p.id}/", {"commission_override": "150"}, format="json")
        self.assertEqual(bad.status_code, 400)


class BookWorkflowTests(PublisherBase):
    def setUp(self):
        super().setUp()
        self.pub = self.make_publisher()
        self.auth(self.pub_user)

    def create(self, **extra):
        data = {"title": "My Book", "author_name": "Jane Roe", "price": "150.00", **extra}
        return self.client.post("/api/publisher/books/", data, format="multipart")

    def pdf(self):
        return SimpleUploadedFile("b.pdf", PDF_BYTES, content_type="application/pdf")

    def test_new_book_is_a_private_draft(self):
        r = self.create()
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["review_status"], "draft")
        self.assertFalse(r.data["is_published"])
        self.assertEqual(r.data["author_name"], "Jane Roe")
        self.logout()
        self.assertEqual(self.client.get(f"/api/books/{r.data['id']}/").status_code, 404)

    def test_publisher_cannot_set_moderation_fields(self):
        r = self.create(is_published="true", review_status="approved")
        self.assertEqual(r.data["review_status"], "draft")
        self.assertFalse(r.data["is_published"])
        patch = self.client.patch(
            f"/api/publisher/books/{r.data['id']}/", {"is_published": True, "review_status": "approved"},
            format="json",
        )
        self.assertEqual(patch.data["review_status"], "draft")

    def test_cannot_submit_without_content(self):
        bid = self.create().data["id"]
        r = self.client.post(f"/api/publisher/books/{bid}/submit/")
        self.assertEqual(r.status_code, 400)

    def test_full_review_cycle(self):
        bid = self.create(pdf_file=self.pdf()).data["id"]
        sub = self.client.post(f"/api/publisher/books/{bid}/submit/")
        self.assertEqual(sub.data["review_status"], "pending")

        # Not public, not buyable while pending.
        self.auth(self.alice)
        self.assertEqual(self.client.get(f"/api/books/{bid}/").status_code, 404)

        self.auth(self.staff)
        queue = self.client.get("/api/admin/book-submissions/")
        self.assertEqual(queue.data["count"], 1)
        self.assertEqual(queue.data["results"][0]["publisher"]["display_name"], "Acme Press")

        # Reject needs a note, then publisher fixes and resubmits.
        self.assertEqual(self.client.post(f"/api/admin/book-submissions/{bid}/reject/", {}, format="json").status_code, 400)
        rej = self.client.post(f"/api/admin/book-submissions/{bid}/reject/", {"note": "Cover missing"}, format="json")
        self.assertEqual(rej.data["review_status"], "rejected")

        self.auth(self.pub_user)
        got = self.client.get(f"/api/publisher/books/{bid}/").data
        self.assertEqual(got["review_note"], "Cover missing")
        self.assertEqual(self.client.post(f"/api/publisher/books/{bid}/submit/").data["review_status"], "pending")

        self.auth(self.staff)
        ok = self.client.post(f"/api/admin/book-submissions/{bid}/approve/")
        self.assertEqual(ok.data["review_status"], "approved")
        self.assertEqual(Book.objects.get(pk=bid).is_published, True)

        self.auth(self.alice)
        pub = self.client.get(f"/api/books/{bid}/")
        self.assertEqual(pub.status_code, 200)
        self.assertEqual(pub.data["publisher_name"], "Acme Press")
        self.assertEqual(pub.data["publisher_slug"], "acme-press")

    def test_editing_price_of_live_book_sends_it_back_to_review(self):
        book = self.make_book(self.pub)
        r = self.client.patch(f"/api/publisher/books/{book.id}/", {"price": "5.00"}, format="json")
        self.assertEqual(r.data["review_status"], "pending")
        self.assertFalse(r.data["is_published"])

    def test_editing_description_keeps_it_live(self):
        book = self.make_book(self.pub)
        r = self.client.patch(f"/api/publisher/books/{book.id}/", {"description": "New blurb"}, format="json")
        self.assertEqual(r.data["review_status"], "approved")
        self.assertTrue(r.data["is_published"])

    def test_same_price_does_not_trigger_review(self):
        book = self.make_book(self.pub, price="100.00")
        r = self.client.patch(f"/api/publisher/books/{book.id}/", {"price": "100.00"}, format="json")
        self.assertEqual(r.data["review_status"], "approved")

    def test_publish_unpublish_only_when_approved(self):
        draft = self.create(pdf_file=self.pdf()).data["id"]
        self.assertEqual(self.client.post(f"/api/publisher/books/{draft}/publish/").status_code, 400)
        live = self.make_book(self.pub)
        off = self.client.post(f"/api/publisher/books/{live.id}/unpublish/")
        self.assertFalse(off.data["is_published"])
        on = self.client.post(f"/api/publisher/books/{live.id}/publish/")
        self.assertTrue(on.data["is_published"])

    def test_publisher_only_sees_and_edits_own_books(self):
        theirs = self.make_publisher(self.other_pub_user, "Olly Books")
        foreign = self.make_book(theirs, "Foreign")
        mine = self.make_book(self.pub, "Mine")
        r = self.client.get("/api/publisher/books/")
        self.assertEqual([b["id"] for b in r.data["results"]], [mine.id])
        self.assertEqual(self.client.get(f"/api/publisher/books/{foreign.id}/").status_code, 404)
        self.assertEqual(self.client.patch(f"/api/publisher/books/{foreign.id}/", {"title": "x"}, format="json").status_code, 404)
        self.assertEqual(self.client.delete(f"/api/publisher/books/{foreign.id}/").status_code, 404)

    def test_delete_blocked_once_readers_own_it(self):
        book = self.make_book(self.pub)
        self.pay(self.alice, book)
        self.assertEqual(self.client.delete(f"/api/publisher/books/{book.id}/").status_code, 409)
        free = self.make_book(self.pub, "Unsold")
        self.assertEqual(self.client.delete(f"/api/publisher/books/{free.id}/").status_code, 204)

    def test_invalid_uploads_rejected(self):
        bad = SimpleUploadedFile("evil.exe", b"MZ", content_type="application/octet-stream")
        r = self.create(pdf_file=bad)
        self.assertEqual(r.status_code, 400)

    def test_video_url_must_be_http(self):
        r = self.create(video_url="ftp://x.example/v.mp4")
        self.assertEqual(r.status_code, 400)

    def test_negative_price_rejected(self):
        self.assertEqual(self.create(price="-1").status_code, 400)

    def test_publisher_can_stream_own_unpublished_book_but_others_cannot(self):
        book = self.make_book(self.pub, live=False)
        r = self.client.get(f"/api/books/{book.id}/file/")
        self.assertEqual(r.status_code, 200)
        self.auth(self.alice)
        self.assertEqual(self.client.get(f"/api/books/{book.id}/file/").status_code, 404)

    def test_publisher_cannot_review_own_book(self):
        book = self.make_book(self.pub)
        r = self.client.post("/api/reviews/", {"book": book.id, "rating": 5, "comment": "great"}, format="json")
        self.assertEqual(r.status_code, 403)

    def test_suspended_publisher_loses_access(self):
        self.pub.status = Publisher.Status.SUSPENDED
        self.pub.save()
        self.assertEqual(self.client.get("/api/publisher/books/").status_code, 403)

    def test_other_users_cannot_see_publishers_pending_book_in_catalogue(self):
        book = self.make_book(self.pub, live=False)
        self.auth(self.alice)
        self.assertNotIn(book.id, [b["id"] for b in self.client.get("/api/books/").data["results"]])
        self.auth(self.pub_user)
        self.assertIn(book.id, [b["id"] for b in self.client.get("/api/books/").data["results"]])


class EarningsTests(PublisherBase):
    def setUp(self):
        super().setUp()
        self.pub = self.make_publisher()
        self.book = self.make_book(self.pub, price="100.00")

    def test_sale_records_commission_and_net(self):
        self.pay(self.alice, self.book)
        entry = EarningEntry.objects.get()
        self.assertEqual((entry.gross, entry.commission, entry.net), (Decimal("100.00"), Decimal("20.00"), Decimal("80.00")))
        self.assertEqual(entry.commission_percent, Decimal("20"))
        self.assertEqual(publishing.balance(self.pub), Decimal("80.00"))

    def test_platform_books_earn_nothing_for_publishers(self):
        self.pay(self.alice, Book.objects.get(pk=self.video_book.pk))
        self.assertEqual(EarningEntry.objects.count(), 0)

    def test_recording_is_idempotent(self):
        payment = self.pay(self.alice, self.book)
        commerce.complete_payment(payment)
        publishing.record_sale(payment)
        self.assertEqual(EarningEntry.objects.count(), 1)

    def test_rate_is_snapshotted_at_sale_time(self):
        self.pay(self.alice, self.book)
        self.pub.commission_override = Decimal("50")
        self.pub.save()
        self.pay(self.bob, self.book)
        nets = sorted(EarningEntry.objects.values_list("net", flat=True))
        self.assertEqual(nets, [Decimal("50.00"), Decimal("80.00")])

    def test_rounding_goes_to_the_platform(self):
        book = self.make_book(self.pub, "Odd", price="33.33")
        self.pay(self.alice, book)
        e = EarningEntry.objects.get(book=book)
        self.assertEqual(e.commission, Decimal("6.67"))
        self.assertEqual(e.net, Decimal("26.66"))
        self.assertEqual(e.commission + e.net, e.gross)

    def test_dev_checkout_sales_are_not_counted_by_default(self):
        with override_settings(PUBLISHER_COUNT_DEV_SALES=False):
            self.pay(self.alice, self.book, gateway=Payment.Gateway.DEV)
        self.assertEqual(EarningEntry.objects.count(), 0)
        with override_settings(PUBLISHER_COUNT_DEV_SALES=True):
            self.pay(self.bob, self.book, gateway=Payment.Gateway.DEV)
        self.assertEqual(EarningEntry.objects.count(), 1)

    def test_free_grants_record_nothing(self):
        free = self.make_book(self.pub, "Free", price="0.00")
        self.pay(self.alice, free, gateway=Payment.Gateway.FREE)
        self.assertEqual(EarningEntry.objects.count(), 0)

    def test_collection_sale_is_split_by_book_price_across_publishers(self):
        other = self.make_publisher(self.other_pub_user, "Olly")
        b2 = self.make_book(other, "Other", price="300.00")
        platform = self.video_book  # 3.99, no publisher
        shelf = Collection.objects.create(title="Bundle", price="360.00", is_published=True)
        for i, b in enumerate([self.book, b2]):
            CollectionItem.objects.create(collection=shelf, book=b, position=i)
        self.pay(self.alice, collection=shelf)
        mine = EarningEntry.objects.get(publisher=self.pub)
        theirs = EarningEntry.objects.get(publisher=other)
        self.assertEqual(mine.gross, Decimal("90.00"))     # 100/400 of 360
        self.assertEqual(theirs.gross, Decimal("270.00"))  # 300/400 of 360
        self.assertEqual(mine.gross + theirs.gross, Decimal("360.00"))
        self.assertIsNone(platform.publisher)

    def test_full_refund_reverses_and_partial_does_not(self):
        payment = self.pay(self.alice, self.book)
        commerce.mark_refunded(payment, refunded_paise=1000)  # partial
        self.assertEqual(publishing.balance(self.pub), Decimal("80.00"))
        commerce.mark_refunded(payment, refunded_paise=payments.to_paise(payment.amount))
        self.assertEqual(publishing.balance(self.pub), Decimal("0.00"))
        self.assertEqual(EarningEntry.objects.filter(kind="refund").count(), 1)
        # Redelivered webhook: no double reversal.
        publishing.reverse_sale(payment)
        self.assertEqual(EarningEntry.objects.filter(kind="refund").count(), 1)

    def test_refund_after_payout_makes_next_balance_negative_and_nets_off(self):
        payment = self.pay(self.alice, self.book)
        publishing.record_payout(self.pub, reference="UTR1", note="", by=self.root)
        commerce.mark_refunded(payment, refunded_paise=payments.to_paise(payment.amount))
        self.assertEqual(publishing.balance(self.pub), Decimal("-80.00"))
        self.pay(self.bob, self.book)
        self.assertEqual(publishing.balance(self.pub), Decimal("0.00"))
        with self.assertRaises(publishing.PublishingError):
            publishing.record_payout(self.pub, reference="UTR2", note="", by=self.root)

    def test_bookkeeping_failure_never_blocks_the_purchase(self):
        from unittest import mock

        with mock.patch.object(publishing, "record_sale", side_effect=RuntimeError("boom")):
            payment = self.pay(self.alice, self.book)
        self.assertEqual(payment.status, Payment.Status.PAID)
        self.assertEqual(EarningEntry.objects.count(), 0)
        # ...and a redelivery heals the ledger.
        commerce.complete_payment(payment)
        self.assertEqual(EarningEntry.objects.count(), 1)


class PayoutTests(PublisherBase):
    def setUp(self):
        super().setUp()
        self.pub = self.make_publisher()
        self.book = self.make_book(self.pub, price="100.00")
        self.pay(self.alice, self.book)
        self.pay(self.bob, self.book)

    def test_superuser_pays_whole_balance_once(self):
        self.auth(self.root)
        r = self.client.post(
            f"/api/admin/publishers/{self.pub.id}/payouts/", {"reference": "UTR123", "note": "Dec"}, format="json"
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["amount"], "160.00")
        self.assertEqual(r.data["entry_count"], 2)
        self.assertEqual(publishing.balance(self.pub), Decimal("0.00"))
        again = self.client.post(
            f"/api/admin/publishers/{self.pub.id}/payouts/", {"reference": "UTR124"}, format="json"
        )
        self.assertEqual(again.status_code, 400)
        self.assertEqual(Payout.objects.count(), 1)

    def test_reference_is_required(self):
        self.auth(self.root)
        r = self.client.post(f"/api/admin/publishers/{self.pub.id}/payouts/", {"reference": " "}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(Payout.objects.count(), 0)

    def test_plain_staff_cannot_pay_out_but_can_list(self):
        self.auth(self.staff)
        r = self.client.post(f"/api/admin/publishers/{self.pub.id}/payouts/", {"reference": "X"}, format="json")
        self.assertEqual(r.status_code, 403)
        self.assertEqual(self.client.get(f"/api/admin/publishers/{self.pub.id}/payouts/").status_code, 200)

    def test_publisher_sees_payouts_and_paid_flags(self):
        publishing.record_payout(self.pub, reference="UTR9", note="", by=self.root)
        self.pay(self.alice, self.make_book(self.pub, "Second", price="50.00"))
        self.auth(self.pub_user)
        payouts = self.client.get("/api/publisher/payouts/").data
        self.assertEqual(len(payouts), 1)
        self.assertEqual(payouts[0]["reference"], "UTR9")
        earn = self.client.get("/api/publisher/earnings/").data["results"]
        self.assertEqual(sorted(e["paid"] for e in earn), [False, True, True])
        summary = self.client.get("/api/publisher/summary/").data
        self.assertEqual(summary["paid_out"], "160.00")
        self.assertEqual(summary["balance"], "40.00")
        self.assertEqual(summary["lifetime_net"], "200.00")
        self.assertEqual(summary["sales_count"], 3)

    def test_payout_emails_publisher(self):
        User.objects.filter(pk=self.pub_user.pk).update(email="pat@example.com")
        self.pub.user.refresh_from_db()
        mail.outbox.clear()
        publishing.record_payout(Publisher.objects.get(pk=self.pub.pk), reference="UTR1", note="", by=self.root)
        self.assertEqual(len(mail.outbox), 1)


class ReportAndPublicTests(PublisherBase):
    def setUp(self):
        super().setUp()
        self.pub = self.make_publisher()
        self.book = self.make_book(self.pub, title="=HYPERLINK(\"http://x\")", price="100.00")
        self.pay(self.alice, self.book)

    def test_publisher_sales_report_and_csv_injection_guard(self):
        self.auth(self.pub_user)
        r = self.client.get("/api/publisher/reports/sales/")
        self.assertEqual(r.data["by_book"][0]["sales"], 1)
        self.assertEqual(r.data["by_book"][0]["net"], "80.00")
        self.assertEqual(len(r.data["monthly"]), 1)
        csv_r = self.client.get("/api/publisher/reports/sales/?export=csv")
        self.assertEqual(csv_r["Content-Type"].split(";")[0], "text/csv")
        body = csv_r.content.decode()
        self.assertIn("'=HYPERLINK", body)
        self.assertNotIn(",=HYPERLINK", body)

    def test_admin_report_totals(self):
        self.auth(self.staff)
        r = self.client.get("/api/admin/reports/publishers/")
        self.assertEqual(r.data["rows"][0]["balance"], "80.00")
        self.assertEqual(r.data["totals"]["commission"], "20.00")
        csv_r = self.client.get("/api/admin/reports/publishers/?export=csv")
        self.assertIn("TOTAL", csv_r.content.decode())

    def test_public_listing_and_profile(self):
        pending = self.make_publisher(self.other_pub_user, "Hidden", Publisher.Status.PENDING)
        self.make_book(pending, "Secret")
        r = self.client.get("/api/publishers/")
        self.assertEqual([p["slug"] for p in r.data["results"]], ["acme-press"])
        self.assertEqual(r.data["results"][0]["book_count"], 1)
        self.assertNotIn("payout_details", r.data["results"][0])
        d = self.client.get("/api/publishers/acme-press/")
        self.assertEqual(d.status_code, 200)
        self.assertEqual(len(d.data["books"]), 1)
        self.assertNotIn("payout_details", d.data)
        self.assertEqual(self.client.get(f"/api/publishers/{pending.slug}/").status_code, 404)

    def test_stats_show_marketplace_numbers(self):
        self.make_publisher(self.other_pub_user, "Newbie", Publisher.Status.PENDING)
        self.auth(self.staff)
        s = self.client.get("/api/admin/stats/").data
        self.assertEqual(s["pending_publishers"], 1)
        self.assertEqual(s["pending_books"], 0)
        self.assertEqual(s["publisher_balance_due"], "80.00")

    def test_publisher_profile_hides_payout_info_from_others(self):
        self.auth(self.alice)
        self.assertEqual(self.client.get("/api/publisher/me/").status_code, 404)
        self.auth(self.pub_user)
        self.assertIn("payout_details", self.client.get("/api/publisher/me/").data)

    def test_profile_patch_cannot_change_status_or_commission(self):
        self.auth(self.pub_user)
        r = self.client.patch(
            "/api/publisher/me/",
            {"bio": "New bio", "status": "pending", "commission_override": "0", "slug": "x"},
            format="json",
        )
        self.assertEqual(r.status_code, 200)
        self.pub.refresh_from_db()
        self.assertEqual(self.pub.bio, "New bio")
        self.assertEqual(self.pub.status, Publisher.Status.APPROVED)
        self.assertIsNone(self.pub.commission_override)
        self.assertEqual(self.pub.slug, "acme-press")
