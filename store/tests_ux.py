"""UX audit fixes: forgiving login, wider search with "did you mean", the name on
certificates, the certificate list and the username after a password reset."""
from datetime import date
from unittest.mock import patch

from django.core import mail
from rest_framework import status

from . import emails, lockout
from .models import Author, Book, Category, Certificate, EmailVerification
from .tests import BaseAPITest


class ForgivingLoginTests(BaseAPITest):
    def login(self, username, password="alicepass123!"):
        return self.client.post(
            "/api/auth/login/", {"username": username, "password": password}, format="json"
        )

    def test_username_is_case_insensitive(self):
        r = self.login("ALICE")
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        self.assertEqual(r.data["user"]["username"], "alice")
        self.assertIn("token", r.data)

    def test_surrounding_spaces_are_ignored(self):
        self.assertEqual(self.login("  alice ").status_code, status.HTTP_200_OK)

    def test_email_address_logs_in(self):
        self.alice.email = "alice@example.com"
        self.alice.save()
        EmailVerification.objects.create(user=self.alice, email=self.alice.email)
        r = self.login("Alice@Example.com")
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        self.assertEqual(r.data["user"]["username"], "alice")

    def test_wrong_password_still_fails_generically(self):
        r = self.login("Alice", password="nope-nope-nope")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        r = self.login("nobody@example.com", password="nope-nope-nope")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)

    def test_every_spelling_counts_against_one_lockout(self):
        for _ in range(3):
            self.login("ALICE", password="wrong-password")
        self.assertEqual(lockout.record_failure("alice"), 4)

    def test_missing_password_is_a_validation_error(self):
        r = self.client.post("/api/auth/login/", {"username": "alice"}, format="json")
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("password", r.data)


class SearchTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        cat = Category.objects.create(name="Productivity")
        self.python = Book.objects.create(
            title="Learning Python", price="5.00", published=date(2024, 1, 1),
            author=Author.objects.create(name="Mark Lutz"), is_published=True,
            category=cat, description="A gentle tour of the language for beginners.",
        )

    def search(self, term):
        return self.client.get("/api/books/", {"search": term})

    def titles(self, r):
        return [b["title"] for b in r.data["results"]]

    def test_search_covers_category_and_description(self):
        self.assertIn("Learning Python", self.titles(self.search("productivity")))
        self.assertIn("Learning Python", self.titles(self.search("gentle tour")))

    def test_hits_have_no_suggestion(self):
        r = self.search("python")
        self.assertIn("Learning Python", self.titles(r))
        self.assertIsNone(r.data["did_you_mean"])

    def test_typo_gets_a_suggestion(self):
        r = self.search("pyhton")
        self.assertEqual(r.data["results"], [])
        self.assertEqual(r.data["did_you_mean"].lower(), "python")

    def test_misspelt_title_suggests_the_title(self):
        r = self.search("Lerning Pyton")
        self.assertEqual(r.data["did_you_mean"], "Learning Python")

    def test_nonsense_gets_no_suggestion(self):
        self.assertIsNone(self.search("zzqxv").data["did_you_mean"])

    def test_suggestions_never_leak_unpublished_titles(self):
        r = self.search("Draft Titel")
        self.assertNotEqual(r.data["did_you_mean"], "Draft Title")

    def test_no_search_no_field(self):
        self.assertNotIn("did_you_mean", self.client.get("/api/books/").data)


class CertificateNameTests(BaseAPITest):
    def test_profile_name_round_trips_and_prints_on_certificates(self):
        self.auth(self.alice)
        r = self.client.patch(
            "/api/auth/me/", {"first_name": " Alice ", "last_name": "Liddell"}, format="json"
        )
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        self.assertEqual((r.data["first_name"], r.data["last_name"]), ("Alice", "Liddell"))
        Certificate.objects.create(code="c1", user=self.alice, book=self.book, score=90)
        mine = self.client.get(f"/api/books/{self.book.id}/certificate/").data
        self.assertEqual(mine["holder_name"], "Alice Liddell")
        public = self.client.get("/api/certificates/c1/").data
        self.assertEqual(public["holder_name"], "Alice L.")

    def test_name_is_not_writable_through_other_fields(self):
        self.auth(self.alice)
        r = self.client.patch("/api/auth/me/", {"username": "mallory"}, format="json")
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.alice.refresh_from_db()
        self.assertEqual(self.alice.username, "alice")

    def test_my_certificates_lists_only_mine(self):
        Certificate.objects.create(code="a1", user=self.alice, book=self.book, score=80)
        Certificate.objects.create(code="b1", user=self.bob, book=self.video_book, score=70)
        self.auth(self.alice)
        r = self.client.get("/api/me/certificates/")
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.assertEqual([c["code"] for c in r.data], ["a1"])
        self.assertEqual(r.data[0]["book_id"], self.book.id)
        self.assertEqual(r.data[0]["book_title"], "Owned Title")

    def test_my_certificates_needs_login(self):
        self.assertIn(
            self.client.get("/api/me/certificates/").status_code,
            (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN),
        )


class ResetTellsUsernameTests(BaseAPITest):
    def test_reset_email_and_response_include_the_username(self):
        self.alice.email = "alice@example.com"
        self.alice.save()
        emails.send_reset_code(self.alice)
        self.assertIn("Your username is: alice", mail.outbox[-1].body)
        with patch.object(emails, "verify", return_value=(True, "")):
            r = self.client.post(
                "/api/auth/password/reset/confirm/",
                {"email": "alice@example.com", "code": "123456", "new_password": "N3w-Pass-Word!9"},
                format="json",
            )
        self.assertEqual(r.status_code, status.HTTP_200_OK, r.data)
        self.assertEqual(r.data["username"], "alice")


class PaymentDetailTests(BaseAPITest):
    def test_owner_sees_their_payment_others_get_404(self):
        from .models import Payment

        p = Payment.objects.create(
            user=self.alice, kind=Payment.Kind.BOOK, book=self.book, amount="9.99",
            gateway="dev", gateway_order_id="order_ABC", status=Payment.Status.PAID,
        )
        self.auth(self.alice)
        r = self.client.get(f"/api/payments/{p.id}/")
        self.assertEqual(r.status_code, status.HTTP_200_OK)
        self.assertEqual(r.data["gateway_order_id"], "order_ABC")
        self.auth(self.bob)
        self.assertEqual(self.client.get(f"/api/payments/{p.id}/").status_code, status.HTTP_404_NOT_FOUND)


class RatingOrderTests(BaseAPITest):
    def setUp(self):
        super().setUp()
        from .models import Purchase, Review

        Book.objects.filter(pk=self.draft.pk).delete()
        # Owned Title: one 4-star review. Video Title: two 4-star reviews.
        # A third, unrated book must come last in both directions.
        self.unrated = Book.objects.create(
            title="Aaa Unrated", price="1.00", published=date(2024, 1, 1),
            author=self.author, is_published=True,
        )
        for user, book in [(self.alice, self.book), (self.alice, self.video_book), (self.bob, self.video_book)]:
            Purchase.objects.get_or_create(user=user, book=book, defaults={"price_paid": book.price})
            Review.objects.create(user=user, book=book, rating=4, comment="ok")

    def titles(self, ordering):
        r = self.client.get("/api/books/", {"ordering": ordering})
        return [b["title"] for b in r.data["results"]]

    def test_unrated_books_sort_last_both_ways(self):
        self.assertEqual(self.titles("-avg_rating"), ["Video Title", "Owned Title", "Aaa Unrated"])
        self.assertEqual(self.titles("avg_rating")[-1], "Aaa Unrated")

    def test_other_orderings_unchanged(self):
        self.assertEqual(self.titles("title"), ["Aaa Unrated", "Owned Title", "Video Title"])


class AdminFilterTests(BaseAPITest):
    def test_staff_status_filter_on_books(self):
        self.auth(self.staff)
        titles = lambda st: {b["title"] for b in self.client.get("/api/books/", {"status": st}).data["results"]}  # noqa: E731
        self.assertEqual(titles("draft"), {"Draft Title"})
        self.assertNotIn("Draft Title", titles("published"))
        self.assertIn("Draft Title", titles(""))

    def test_status_filter_ignored_for_readers(self):
        r = self.client.get("/api/books/", {"status": "draft"})
        self.assertNotIn("Draft Title", [b["title"] for b in r.data["results"]])
        self.assertTrue(r.data["results"])

    def test_user_flag_filters_and_purchase_ordering(self):
        from .models import Purchase

        self.bob.is_active = False
        self.bob.save()
        Purchase.objects.create(user=self.alice, book=self.book, price_paid="9.99")
        self.auth(self.staff)
        names = lambda **q: [u["username"] for u in self.client.get("/api/admin/users/", q).data["results"]]  # noqa: E731
        self.assertEqual(names(is_staff="true"), ["admin"])
        self.assertEqual(names(is_active="false"), ["bob"])
        self.assertNotIn("admin", names(is_staff="false"))
        self.assertEqual(names(ordering="-purchase_count")[0], "alice")

    def test_publisher_and_submission_ordering(self):
        self.auth(self.staff)
        self.assertEqual(
            self.client.get("/api/admin/publishers/", {"ordering": "-balance_amt"}).status_code, 200
        )
        self.assertEqual(
            self.client.get("/api/admin/book-submissions/", {"ordering": "-updated_at", "status": "all"}).status_code,
            200,
        )

    def test_stats_weekly_revenue(self):
        from datetime import timedelta

        from django.utils import timezone

        from .models import Payment

        def pay(amount, days_ago):
            p = Payment.objects.create(
                user=self.alice, kind=Payment.Kind.BOOK, book=self.book, amount=amount,
                gateway="razorpay", status=Payment.Status.PAID,
                gateway_order_id=f"order_{amount}_{days_ago}",
            )
            Payment.objects.filter(pk=p.pk).update(created_at=timezone.now() - timedelta(days=days_ago))

        pay("10.00", 1)
        pay("5.00", 9)
        pay("7.00", 20)
        self.auth(self.staff)
        data = self.client.get("/api/admin/stats/").data
        self.assertEqual(float(data["revenue_7d"]), 10.0)
        self.assertEqual(float(data["revenue_prev_7d"]), 5.0)
        self.assertEqual(float(data["revenue"]), 22.0)
