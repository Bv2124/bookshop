""""Complete the collection" prorated pricing, and the admin queue's
"changed since last approval" diff for publisher resubmissions."""
from datetime import date
from decimal import Decimal
from unittest import mock

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework import status

from . import pricing
from .models import (
    Book,
    Category,
    Collection,
    CollectionItem,
    CollectionPurchase,
    EarningEntry,
    Payment,
    Purchase,
)
from .tests import PDF_BYTES, RZP_KEYS, BaseAPITest
from .tests_publishers import PublisherBase


@override_settings(PAYMENTS_DEV_CHECKOUT=True)
class CompleteTheCollectionTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        self.b1 = self._book("One", "100.00")
        self.b2 = self._book("Two", "200.00")
        self.b3 = self._book("Three", "300.00")
        self.col = Collection.objects.create(
            title="Bundle", price="450.00", is_open=False, is_published=True
        )
        for i, b in enumerate((self.b1, self.b2, self.b3)):
            CollectionItem.objects.create(collection=self.col, book=b, position=i)

    def _book(self, title, price):
        return Book.objects.create(
            title=title, price=price, published=date(2024, 1, 1),
            author=self.author, is_published=True,
        )

    def own(self, user, *books):
        for b in books:
            Purchase.objects.create(user=user, book=b, price_paid=b.price)

    def detail(self):
        return self.client.get(f"/api/collections/{self.col.slug}/")

    def checkout(self, **extra):
        return self.client.post(
            "/api/payments/checkout/",
            {"item_type": "collection", "collection_slug": self.col.slug, **extra},
            format="json",
        )

    # -- the quote ------------------------------------------------------------

    def test_anonymous_sees_bundle_price(self):
        r = self.detail()
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["price_for_you"], "450.00")
        self.assertEqual(r.data["price_for_you"], r.data["price"])
        self.assertEqual(r.data["owned_count"], 0)

    def test_owns_none_pays_bundle_price(self):
        self.auth(self.alice)
        r = self.detail()
        self.assertEqual(r.data["price_for_you"], "450.00")
        self.assertEqual(r.data["owned_count"], 0)

    def test_prorated_by_value_of_books_still_missing(self):
        # Owns ₹100 of ₹600 -> pays 450 * 500/600 = 375.00
        self.own(self.alice, self.b1)
        self.auth(self.alice)
        r = self.detail()
        self.assertEqual(r.data["price_for_you"], "375.00")
        self.assertEqual(r.data["owned_count"], 1)
        self.assertEqual(r.data["price"], "450.00")

    def test_owns_all_is_zero_and_checkout_is_refused(self):
        self.own(self.alice, self.b1, self.b2, self.b3)
        self.auth(self.alice)
        r = self.detail()
        self.assertEqual(r.data["price_for_you"], "0.00")
        self.assertEqual(r.data["owned_count"], 3)
        co = self.checkout()
        self.assertEqual(co.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(co.data["code"], "owned_all_books")
        self.assertFalse(Payment.objects.filter(user=self.alice).exists())

    def test_rounding_is_half_up_to_the_paisa(self):
        # 100 * 2/3 = 66.666... -> 66.67 ; 0.05 * 1/2 = 0.025 -> 0.03
        books = [type("B", (), {"id": i, "price": Decimal("1.00")})() for i in (1, 2, 3)]
        self.assertEqual(pricing.prorate(Decimal("100.00"), books, {1}), Decimal("66.67"))
        two = books[:2]
        self.assertEqual(pricing.prorate(Decimal("0.05"), two, {1}), Decimal("0.03"))

    def test_never_above_bundle_price_or_below_zero(self):
        books = [type("B", (), {"id": i, "price": Decimal("10.00")})() for i in (1, 2)]
        self.assertEqual(pricing.prorate(Decimal("15.00"), books, set()), Decimal("15.00"))
        self.assertEqual(pricing.prorate(Decimal("15.00"), books, {1, 2}), Decimal("0.00"))

    def test_free_books_fall_back_to_a_count(self):
        books = [type("B", (), {"id": i, "price": Decimal("0")})() for i in (1, 2, 3, 4)]
        self.assertEqual(pricing.prorate(Decimal("100.00"), books, {1}), Decimal("75.00"))

    def test_access_through_an_open_collection_counts_as_owned(self):
        free = Collection.objects.create(title="Free", price="0", is_open=True, is_published=True)
        CollectionItem.objects.create(collection=free, book=self.b3, position=0)
        self.auth(self.alice)
        # Owns ₹300 of ₹600 -> 225.00
        self.assertEqual(self.detail().data["price_for_you"], "225.00")

    def test_open_collections_are_unchanged(self):
        self.col.is_open = True
        self.col.save()
        self.own(self.alice, self.b1)
        self.auth(self.alice)
        r = self.detail()
        self.assertEqual(r.data["price_for_you"], r.data["price"])

    # -- checkout charges the quote -------------------------------------------

    def test_order_amount_equals_price_for_you(self):
        self.own(self.alice, self.b2)  # 450 * 400/600 = 300.00
        self.auth(self.alice)
        quoted = self.detail().data["price_for_you"]
        self.assertEqual(quoted, "300.00")
        co = self.checkout(amount="1.00")  # a client amount is ignored
        self.assertEqual(co.status_code, status.HTTP_201_CREATED, co.data)
        self.assertEqual(co.data["amount_display"], quoted)
        self.assertEqual(co.data["amount"], 30000)
        self.assertEqual(Payment.objects.get(gateway_order_id=co.data["order_id"]).amount, Decimal(quoted))

    @override_settings(**RZP_KEYS)
    def test_razorpay_order_is_created_for_the_prorated_amount(self):
        self.own(self.alice, self.b1)
        self.auth(self.alice)
        with mock.patch(
            "store.payments.create_order", return_value={"id": "order_rzp_test1"}
        ) as create:
            co = self.checkout()
        self.assertEqual(co.status_code, status.HTTP_201_CREATED, co.data)
        self.assertEqual(Decimal(create.call_args.args[0]), Decimal("375.00"))

    def test_verify_grants_at_the_server_amount(self):
        self.own(self.alice, self.b1)
        self.auth(self.alice)
        co = self.checkout()
        v = self.client.post(
            "/api/payments/verify/",
            {"order_id": co.data["order_id"], "dev": True, "amount": "1.00"},
            format="json",
        )
        self.assertEqual(v.status_code, 200, v.data)
        cp = CollectionPurchase.objects.get(user=self.alice, collection=self.col)
        self.assertEqual(cp.price_paid, Decimal("375.00"))
        self.assertEqual(Payment.objects.get(gateway_order_id=co.data["order_id"]).amount, Decimal("375.00"))

    def test_owner_of_nothing_is_charged_the_bundle(self):
        self.auth(self.bob)
        co = self.checkout()
        self.assertEqual(co.data["amount_display"], "450.00")


class ProratedPublisherSplitTests(PublisherBase):
    def test_only_books_bought_with_the_bundle_earn(self):
        pub = self.make_publisher()
        a = self.make_book(pub, "A", price="100.00")
        b = self.make_book(pub, "B", price="300.00")
        col = Collection.objects.create(title="Pair", price="200.00", is_published=True)
        CollectionItem.objects.create(collection=col, book=a, position=0)
        CollectionItem.objects.create(collection=col, book=b, position=1)
        Purchase.objects.create(user=self.alice, book=a, price_paid="100.00")
        quote = pricing.collection_quote(self.alice, col)
        self.assertEqual(quote.price, Decimal("150.00"))
        payment = self.pay(self.alice, collection=col, amount=quote.price)
        entries = EarningEntry.objects.filter(payment=payment)
        self.assertEqual([e.book_id for e in entries], [b.id])
        self.assertEqual(entries[0].gross, Decimal("150.00"))


class ChangesSinceApprovalTests(PublisherBase):
    def setUp(self):
        super().setUp()
        self.pub = self.make_publisher()
        self.cat = Category.objects.create(name="Business")

    def submit_new(self):
        self.auth(self.pub_user)
        bid = self.client.post(
            "/api/publisher/books/",
            {
                "title": "My Book", "author_name": "Jane Roe", "price": "199.00",
                "pdf_file": SimpleUploadedFile("b.pdf", PDF_BYTES, content_type="application/pdf"),
            },
            format="multipart",
        ).data["id"]
        self.client.post(f"/api/publisher/books/{bid}/submit/")
        return bid

    def row(self, bid):
        self.auth(self.staff)
        rows = self.client.get("/api/admin/book-submissions/?status=all").data["results"]
        return next(r for r in rows if r["id"] == bid)

    def test_new_submission_has_no_diff(self):
        bid = self.submit_new()
        self.assertIsNone(self.row(bid)["changes_since_approval"])
        self.assertIsNone(Book.objects.get(pk=bid).approved_snapshot)

    def test_approval_stores_a_snapshot(self):
        bid = self.submit_new()
        self.auth(self.staff)
        ok = self.client.post(f"/api/admin/book-submissions/{bid}/approve/")
        self.assertEqual(ok.status_code, 200, ok.data)
        self.assertEqual(ok.data["changes_since_approval"], [])
        snap = Book.objects.get(pk=bid).approved_snapshot
        self.assertEqual(snap["price"], "199.00")
        self.assertEqual(snap["title"], "My Book")
        self.assertEqual(snap["author"], "Jane Roe")
        self.assertTrue(snap["pdf_file"])

    def test_resubmission_lists_what_changed(self):
        bid = self.submit_new()
        self.auth(self.staff)
        self.client.post(f"/api/admin/book-submissions/{bid}/approve/")

        self.auth(self.pub_user)
        r = self.client.patch(
            f"/api/publisher/books/{bid}/",
            {
                "price": "249.00",
                "title": "My Book (2nd ed.)",
                "pdf_file": SimpleUploadedFile("new.pdf", PDF_BYTES, content_type="application/pdf"),
            },
            format="multipart",
        )
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["review_status"], "pending")
        Book.objects.filter(pk=bid).update(category=self.cat)

        changes = {c["field"]: c for c in self.row(bid)["changes_since_approval"]}
        self.assertEqual(
            changes["price"],
            {"field": "price", "label": "Price", "before": "199.00", "after": "249.00"},
        )
        self.assertEqual(changes["title"]["before"], "My Book")
        self.assertEqual(changes["title"]["after"], "My Book (2nd ed.)")
        self.assertEqual(
            changes["pdf_file"],
            {"field": "pdf_file", "label": "PDF", "before": None, "after": "replaced"},
        )
        self.assertEqual(changes["category"]["before"], "")
        self.assertEqual(changes["category"]["after"], "Business")
        self.assertNotIn("author", changes)
        self.assertNotIn("audio_file", changes)

    def test_reapproval_resets_the_baseline(self):
        bid = self.submit_new()
        self.auth(self.staff)
        self.client.post(f"/api/admin/book-submissions/{bid}/approve/")
        self.auth(self.pub_user)
        self.client.patch(f"/api/publisher/books/{bid}/", {"price": "249.00"}, format="json")
        self.auth(self.staff)
        ok = self.client.post(f"/api/admin/book-submissions/{bid}/approve/")
        self.assertEqual(ok.data["changes_since_approval"], [])
        self.assertEqual(Book.objects.get(pk=bid).approved_snapshot["price"], "249.00")

    def test_long_description_is_trimmed(self):
        bid = self.submit_new()
        self.auth(self.staff)
        self.client.post(f"/api/admin/book-submissions/{bid}/approve/")
        Book.objects.filter(pk=bid).update(description="x" * 500)
        change = next(
            c for c in self.row(bid)["changes_since_approval"] if c["field"] == "description"
        )
        self.assertEqual(change["before"], "")
        self.assertLessEqual(len(change["after"]), 140)
