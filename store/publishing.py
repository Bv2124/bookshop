"""Marketplace rules: publisher onboarding, book review, and the earnings ledger.

Money flow (kept deliberately simple and auditable):

1. A buyer pays the platform (Razorpay). Nothing about that changes.
2. When the payment settles, ``record_sale`` writes one ``EarningEntry`` per
   publisher-owned book in it: ``gross`` (the book's share of what was paid),
   the ``commission`` at the publisher's rate *at that moment*, and ``net`` (what
   the publisher earns). Platform-owned books earn nothing here.
3. A full refund writes the mirror-image negative entries (``reverse_sale``).
4. Whenever the admin has really sent the money, ``record_payout`` settles every
   unpaid entry in one ``Payout`` row.

A publisher's balance is therefore ``sum(net)`` of entries with no payout - one
query, no running totals to drift. All amounts are Decimal rupees; each share is
rounded half-up to the paisa and the rounding stays with the platform.
"""
from __future__ import annotations

import logging
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.conf import settings
from django.db import transaction
from django.db.models import (
    Count,
    DecimalField,
    IntegerField,
    OuterRef,
    Q,
    Subquery,
    Sum,
    Value,
)
from django.db.models.functions import Coalesce, TruncMonth
from django.utils import timezone

from . import emails
from .models import Book, EarningEntry, Payment, Payout, Publisher

logger = logging.getLogger("store.publishing")

CENT = Decimal("0.01")
ZERO = Decimal("0.00")


class PublishingError(Exception):
    """A rule violation the view turns into a 400 with this message."""


def money(value) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


# ---------------------------------------------------------------------------
# Earnings ledger
# ---------------------------------------------------------------------------

def _counts_as_real_money(payment: Payment) -> bool:
    if payment.gateway == Payment.Gateway.RAZORPAY:
        return True
    if payment.gateway == Payment.Gateway.DEV:
        return bool(getattr(settings, "PUBLISHER_COUNT_DEV_SALES", False))
    return False  # free grants move no money


def _shares(payment: Payment) -> list[tuple[Book, Decimal]]:
    """How much of ``payment`` each publisher-owned book is responsible for."""
    amount = Decimal(payment.amount)
    if payment.kind == Payment.Kind.BOOK:
        book = payment.book
        if book is not None and book.publisher_id:
            return [(book, amount)]
        return []

    collection = payment.collection
    if collection is None:
        return []
    books = [
        item.book
        for item in collection.items.select_related("book__publisher").all()
    ]
    if not books:
        return []
    # "Complete the collection" (store/pricing.py): a buyer who already owned
    # some of the books paid only for the rest, so only those books share the
    # payment — the owned ones' publishers were paid when they were first sold.
    from .pricing import owned_in_collection

    owned_before = owned_in_collection(
        payment.user, collection, books, before=payment.created_at
    )
    if owned_before and len(owned_before) < len(books):
        books = [b for b in books if b.id not in owned_before]
    # A bundle's price is split in proportion to the books' own prices (equally
    # if they're all free), so each publisher is credited for their part of it.
    total = sum((Decimal(b.price) for b in books), ZERO)
    out = []
    for book in books:
        if not book.publisher_id:
            continue
        weight = (Decimal(book.price) / total) if total > 0 else (Decimal(1) / len(books))
        out.append((book, money(amount * weight)))
    return out


def record_sale(payment: Payment) -> list[EarningEntry]:
    """Credit publishers for a settled payment. Idempotent (a payment credits a
    book once), so the verify call and the webhook can both run it."""
    if payment.status != Payment.Status.PAID or not _counts_as_real_money(payment):
        return []
    entries = []
    for book, gross in _shares(payment):
        publisher = book.publisher
        pct = publisher.commission_percent
        commission = money(gross * pct / Decimal(100))
        entry, created = EarningEntry.objects.get_or_create(
            payment=payment,
            book=book,
            kind=EarningEntry.Kind.SALE,
            defaults={
                "publisher": publisher,
                "book_title": book.title[:200],
                "gross": money(gross),
                "commission_percent": pct,
                "commission": commission,
                "net": money(gross) - commission,
            },
        )
        if created:
            entries.append(entry)
    if entries:
        logger.info("Payment %s credited %s publisher entr(ies)", payment.pk, len(entries))
    return entries


def reverse_sale(payment: Payment) -> list[EarningEntry]:
    """Undo a payment's earnings (full refund): a negative twin of each sale
    entry, so a payout that already went out is netted off the next one."""
    reversals = []
    for sale in EarningEntry.objects.filter(
        payment=payment, kind=EarningEntry.Kind.SALE
    ):
        entry, created = EarningEntry.objects.get_or_create(
            payment=payment,
            book=sale.book,
            kind=EarningEntry.Kind.REFUND,
            defaults={
                "publisher": sale.publisher,
                "book_title": sale.book_title,
                "gross": -sale.gross,
                "commission_percent": sale.commission_percent,
                "commission": -sale.commission,
                "net": -sale.net,
            },
        )
        if created:
            reversals.append(entry)
    return reversals


def _sum_net(qs) -> Decimal:
    return money(qs.aggregate(s=Sum("net"))["s"] or ZERO)


def balance(publisher: Publisher) -> Decimal:
    """What the platform currently owes this publisher."""
    return _sum_net(EarningEntry.objects.filter(publisher=publisher, payout__isnull=True))


def lifetime_net(publisher: Publisher) -> Decimal:
    return _sum_net(EarningEntry.objects.filter(publisher=publisher))


def paid_out(publisher: Publisher) -> Decimal:
    return money(
        Payout.objects.filter(publisher=publisher).aggregate(s=Sum("amount"))["s"] or ZERO
    )


def sales_count(publisher: Publisher) -> int:
    return EarningEntry.objects.filter(
        publisher=publisher, kind=EarningEntry.Kind.SALE
    ).count()


def record_payout(publisher: Publisher, *, reference: str, note: str, by) -> Payout:
    """Settle the publisher's whole outstanding balance in one payout."""
    reference = (reference or "").strip()
    if not reference:
        raise PublishingError("Enter the bank/UPI reference of the transfer you made.")
    with transaction.atomic():
        pending = list(
            EarningEntry.objects.select_for_update()
            .filter(publisher=publisher, payout__isnull=True)
            .values_list("id", "net")
        )
        amount = sum((net for _, net in pending), ZERO)
        if amount <= 0:
            raise PublishingError("There is no balance to pay out.")
        payout = Payout.objects.create(
            publisher=publisher,
            amount=amount,
            reference=reference[:120],
            note=(note or "")[:300],
            created_by=by,
        )
        EarningEntry.objects.filter(id__in=[i for i, _ in pending]).update(payout=payout)
    logger.info("Payout %s of %s recorded for publisher %s", payout.pk, amount, publisher.pk)
    emails.send_notice(
        publisher.user,
        "Your Vaasi payout has been sent",
        f"Hi {publisher.user.username},\n\nWe've sent you {amount} "
        f"({settings.PAYMENTS_CURRENCY}). Reference: {payout.reference}.\n\n"
        f"It covers {len(pending)} ledger entr(ies); see Earnings in your "
        f"publisher dashboard for the breakdown.\n",
        cta=("View earnings", "/publisher/earnings"),
    )
    return payout


# ---------------------------------------------------------------------------
# Publisher lifecycle (admin actions)
# ---------------------------------------------------------------------------

def approve_publisher(publisher: Publisher) -> Publisher:
    if publisher.status not in (Publisher.Status.PENDING, Publisher.Status.REJECTED):
        raise PublishingError("Only a pending or rejected application can be approved.")
    publisher.status = Publisher.Status.APPROVED
    publisher.status_note = ""
    publisher.approved_at = timezone.now()
    publisher.save(update_fields=["status", "status_note", "approved_at"])
    emails.send_notice(
        publisher.user,
        "You're approved as a Vaasi publisher",
        f"Hi {publisher.user.username},\n\nYour publisher account "
        f"\"{publisher.display_name}\" is approved. You can now add books from your "
        f"publisher dashboard; each book is reviewed before it goes live.\n",
        cta=("Open publisher studio", "/publisher"),
    )
    return publisher


def reject_publisher(publisher: Publisher, reason: str) -> Publisher:
    reason = (reason or "").strip()
    if not reason:
        raise PublishingError("Give a reason so the applicant knows what to fix.")
    if publisher.status not in (Publisher.Status.PENDING, Publisher.Status.APPROVED):
        raise PublishingError("This application can't be rejected right now.")
    publisher.status = Publisher.Status.REJECTED
    publisher.status_note = reason[:300]
    publisher.save(update_fields=["status", "status_note"])
    if Book.objects.filter(publisher=publisher, is_published=True).exists():
        Book.objects.filter(publisher=publisher).update(is_published=False)
    emails.send_notice(
        publisher.user,
        "Your Vaasi publisher application",
        f"Hi {publisher.user.username},\n\nWe couldn't approve your publisher "
        f"application yet.\n\nReason: {publisher.status_note}\n\nYou can update your "
        f"details and apply again from your account.\n",
        cta=("Update your application", "/account"),
    )
    return publisher


def suspend_publisher(publisher: Publisher, reason: str) -> Publisher:
    reason = (reason or "").strip()
    if not reason:
        raise PublishingError("Give a reason for the suspension.")
    if publisher.status != Publisher.Status.APPROVED:
        raise PublishingError("Only an approved publisher can be suspended.")
    publisher.status = Publisher.Status.SUSPENDED
    publisher.status_note = reason[:300]
    publisher.save(update_fields=["status", "status_note"])
    # Take their catalogue offline. Readers who already bought keep access.
    Book.objects.filter(publisher=publisher).update(is_published=False)
    emails.send_notice(
        publisher.user,
        "Your Vaasi publisher account is suspended",
        f"Hi {publisher.user.username},\n\nYour publisher account has been "
        f"suspended and your books are hidden from the store.\n\nReason: "
        f"{publisher.status_note}\n\nContact support if you think this is a mistake.\n",
        cta=("Contact support", "/contact"),
    )
    return publisher


def reinstate_publisher(publisher: Publisher) -> Publisher:
    if publisher.status != Publisher.Status.SUSPENDED:
        raise PublishingError("Only a suspended publisher can be reinstated.")
    publisher.status = Publisher.Status.APPROVED
    publisher.status_note = ""
    publisher.save(update_fields=["status", "status_note"])
    # Books stay offline until the publisher republishes them (approved ones
    # need no new review).
    return publisher


# ---------------------------------------------------------------------------
# Book review workflow
# ---------------------------------------------------------------------------

def submit_book(book: Book) -> Book:
    R = Book.ReviewStatus
    if book.review_status not in (R.DRAFT, R.REJECTED):
        raise PublishingError("This book is already submitted or live.")
    if not (book.title or "").strip():
        raise PublishingError("Add a title before submitting.")
    if not (book.has_pdf or book.has_audio or book.has_video):
        raise PublishingError("Upload at least a PDF, audio or video (or a video link).")
    if Decimal(book.price) < 0:
        raise PublishingError("The price can't be negative.")
    book.review_status = R.PENDING
    book.review_note = ""
    book.is_published = False
    book.save(update_fields=["review_status", "review_note", "is_published"])
    return book


# What a reviewer approves: (snapshot key, label, kind). Files (and the video
# link) are compared by stored name only - the reviewer just needs to know the
# content was swapped, not two opaque storage paths.
REVIEW_SNAPSHOT_FIELDS = (
    ("title", "Title", "text"),
    ("author", "Author", "text"),
    ("category", "Category", "text"),
    ("price", "Price", "price"),
    ("description", "Description", "long"),
    ("cover_image", "Cover", "file"),
    ("pdf_file", "PDF", "file"),
    ("audio_file", "Audio", "file"),
    ("video_file", "Video", "file"),
    ("video_url", "Video link", "file"),
)
_LONG_TEXT_PREVIEW = 140


def review_snapshot(book: Book) -> dict:
    """The review-relevant state of ``book`` as plain JSON (stored on approval)."""
    def name(f) -> str:
        return (f.name or "") if f else ""

    return {
        "title": book.title,
        "description": book.description or "",
        "price": str(money(book.price)),
        "author": book.author.name if book.author_id else "",
        "category": book.category.name if book.category_id else "",
        "pdf_file": name(book.pdf_file),
        "audio_file": name(book.audio_file),
        "video_file": name(book.video_file),
        "video_url": book.video_url or "",
        "cover_image": name(book.cover_image),
    }


def changes_since_approval(book: Book) -> list[dict] | None:
    """``None`` if the book was never approved, else ``[{field, label, before,
    after}]`` for every review field that differs from the approved snapshot.
    A file change reports ``before: None`` and ``after`` "replaced" / "added" /
    "removed"; long text is trimmed to a preview."""
    snap = book.approved_snapshot
    if snap is None:
        return None
    now = review_snapshot(book)
    out = []
    for field, label, kind in REVIEW_SNAPSHOT_FIELDS:
        if field not in snap:
            continue
        before, after = snap.get(field) or "", now.get(field) or ""
        if before == after:
            continue
        if kind == "file":
            change = "replaced" if before and after else ("added" if after else "removed")
            out.append({"field": field, "label": label, "before": None, "after": change})
            continue
        if kind == "long":
            before, after = (
                v if len(v) <= _LONG_TEXT_PREVIEW else v[: _LONG_TEXT_PREVIEW - 1] + "\u2026"
                for v in (before, after)
            )
        out.append({"field": field, "label": label, "before": before, "after": after})
    return out


def approve_book(book: Book) -> Book:
    R = Book.ReviewStatus
    if book.review_status != R.PENDING:
        raise PublishingError("Only a pending submission can be approved.")
    if book.publisher_id and not book.publisher.is_approved:
        raise PublishingError("This publisher isn't approved, so the book can't go live.")
    book.review_status = R.APPROVED
    book.review_note = ""
    book.is_published = True
    # The baseline the next resubmission is compared against (admin queue).
    book.approved_snapshot = review_snapshot(book)
    book.save(update_fields=["review_status", "review_note", "is_published", "approved_snapshot"])
    if book.publisher_id:
        emails.send_notice(
            book.publisher.user,
            f"\"{book.title}\" is live on Vaasi",
            f"Hi {book.publisher.user.username},\n\nYour book \"{book.title}\" was "
            f"approved and is now in the store.\n",
            cta=("View in the store", f"/books/{book.pk}"),
        )
    return book


def reject_book(book: Book, note: str) -> Book:
    R = Book.ReviewStatus
    note = (note or "").strip()
    if not note:
        raise PublishingError("Explain what needs to change so the publisher can fix it.")
    if book.review_status != R.PENDING:
        raise PublishingError("Only a pending submission can be rejected.")
    book.review_status = R.REJECTED
    book.review_note = note[:300]
    book.is_published = False
    book.save(update_fields=["review_status", "review_note", "is_published"])
    if book.publisher_id:
        emails.send_notice(
            book.publisher.user,
            f"\"{book.title}\" needs changes",
            f"Hi {book.publisher.user.username},\n\nWe couldn't approve \"{book.title}\" "
            f"yet.\n\nFeedback: {book.review_note}\n\nEdit the book and submit it "
            f"again from your publisher dashboard.\n",
            cta=("Edit your book", "/publisher/books"),
        )
    return book


# ---------------------------------------------------------------------------
# Reporting
# ---------------------------------------------------------------------------

def _dec_sub(**filters):
    """Subquery: Sum of ``net`` over a publisher's entries (avoids the row
    multiplication of joining books AND entries in one aggregate)."""
    return Coalesce(
        Subquery(
            EarningEntry.objects.filter(publisher=OuterRef("pk"), **filters)
            .values("publisher")
            .annotate(s=Sum("net"))
            .values("s"),
            output_field=DecimalField(max_digits=14, decimal_places=2),
        ),
        Value(ZERO),
        output_field=DecimalField(max_digits=14, decimal_places=2),
    )


def _count_sub(model, **filters):
    return Coalesce(
        Subquery(
            model.objects.filter(publisher=OuterRef("pk"), **filters)
            .values("publisher")
            .annotate(c=Count("id"))
            .values("c"),
            output_field=IntegerField(),
        ),
        Value(0),
        output_field=IntegerField(),
    )


def annotate_publishers(qs):
    """Add balance / lifetime_net / book_count / pending_books to a Publisher
    queryset in a fixed number of queries."""
    return qs.annotate(
        balance_amt=_dec_sub(payout__isnull=True),
        lifetime_amt=_dec_sub(),
        book_count_n=_count_sub(Book),
        pending_books_n=_count_sub(Book, review_status=Book.ReviewStatus.PENDING),
    )


def monthly_report(publisher: Publisher, months: int = 12) -> list[dict]:
    since = timezone.now() - timedelta(days=31 * max(1, months))
    rows = (
        EarningEntry.objects.filter(publisher=publisher, created_at__gte=since)
        .annotate(month=TruncMonth("created_at"))
        .values("month")
        .annotate(
            sales=Count("id", filter=Q(kind=EarningEntry.Kind.SALE)),
            gross=Sum("gross"),
            commission=Sum("commission"),
            net=Sum("net"),
        )
        .order_by("month")
    )
    return [
        {
            "month": r["month"].strftime("%Y-%m"),
            "sales": r["sales"],
            "gross": str(money(r["gross"] or ZERO)),
            "commission": str(money(r["commission"] or ZERO)),
            "net": str(money(r["net"] or ZERO)),
        }
        for r in rows
    ]


def by_book_report(publisher: Publisher) -> list[dict]:
    rows = (
        EarningEntry.objects.filter(publisher=publisher)
        .values("book_id", "book_title")
        .annotate(
            sales=Count("id", filter=Q(kind=EarningEntry.Kind.SALE)),
            gross=Sum("gross"),
            commission=Sum("commission"),
            net=Sum("net"),
        )
        .order_by("-net", "book_title")
    )
    return [
        {
            "book_id": r["book_id"],
            "title": r["book_title"],
            "sales": r["sales"],
            "gross": str(money(r["gross"] or ZERO)),
            "commission": str(money(r["commission"] or ZERO)),
            "net": str(money(r["net"] or ZERO)),
        }
        for r in rows
    ]


def platform_report() -> dict:
    """Per-publisher totals for the admin payout report."""
    rows = []
    totals = {k: ZERO for k in ("gross", "commission", "net", "paid_out", "balance")}
    totals["sales"] = 0
    # One grouped query each, not two queries per publisher. order_by() drops the
    # models' default ordering, which would otherwise split the groups.
    earned = {
        r["publisher_id"]: r
        for r in EarningEntry.objects.values("publisher_id")
        .annotate(
            sales=Count("id", filter=Q(kind=EarningEntry.Kind.SALE)),
            gross=Sum("gross"),
            commission=Sum("commission"),
        )
        .order_by()
    }
    paid_by = dict(
        Payout.objects.values("publisher_id")
        .annotate(s=Sum("amount"))
        .order_by()
        .values_list("publisher_id", "s")
    )
    for p in annotate_publishers(Publisher.objects.all()).order_by("display_name"):
        agg = earned.get(p.id, {"sales": 0, "gross": None, "commission": None})
        paid = money(paid_by.get(p.id) or ZERO)
        row = {
            "publisher_id": p.id,
            "display_name": p.display_name,
            "sales": agg["sales"],
            "gross": money(agg["gross"] or ZERO),
            "commission": money(agg["commission"] or ZERO),
            "net": money(p.lifetime_amt),
            "paid_out": paid,
            "balance": money(p.balance_amt),
        }
        rows.append(row)
        totals["sales"] += row["sales"]
        for k in ("gross", "commission", "net", "paid_out", "balance"):
            totals[k] += row[k]
    return {
        "rows": [{k: (str(v) if isinstance(v, Decimal) else v) for k, v in r.items()} for r in rows],
        "totals": {k: (str(v) if isinstance(v, Decimal) else v) for k, v in totals.items()},
    }


def csv_safe(value) -> str:
    """Neutralise spreadsheet formula injection: titles and names are typed by
    publishers, and Excel/Sheets run cells that start with = + - @."""
    text = "" if value is None else str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text
