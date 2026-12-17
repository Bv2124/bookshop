"""Commerce orchestration — the rules that turn "I want to buy X" into a
gateway order, and a *verified* payment into durable ownership.

This module is the single place that:
  * decides what something costs (always from the database, never the client),
  * enforces the "can't buy what you already own / isn't for sale" rules,
  * creates the :class:`~store.models.Payment` + gateway order, and
  * grants ownership **atomically and idempotently** once a payment is verified.

Idempotency matters because ownership can be granted from two independent code
paths for the *same* payment: the browser's verify call AND Razorpay's webhook
(see store/views.py). Both funnel through :func:`complete_payment`, which
short-circuits if the payment is already PAID and uses ``get_or_create`` for the
ownership row — so granting twice is harmless.
"""

from __future__ import annotations

import logging
import uuid
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from . import emails, payments, publishing
from .access import user_can_read
from .models import (
    CollectionPurchase,
    Payment,
    Purchase,
)

logger = logging.getLogger("store.payments")

# A CREATED payment younger than this is re-used by a repeat checkout for the
# same item instead of opening yet another gateway order (PAY-2). Razorpay
# orders stay payable for far longer, so this only bounds how stale a row we
# hand back to the browser.
PAYMENT_REUSE_WINDOW = timedelta(minutes=15)


class CheckoutError(Exception):
    """A business-rule failure when starting checkout (already owned, free item,
    not for sale, gateway unavailable). The view maps ``code`` to an HTTP status:

        "owned" / "free" / "not_for_sale" / "unavailable_item" / "invalid"
                                                       -> 400 Bad Request
        "unavailable" (no gateway at all)              -> 503 Service Unavailable
    """

    def __init__(self, message: str, code: str = "invalid"):
        super().__init__(message)
        self.message = message
        self.code = code


def _new_dev_order_id() -> str:
    """Locally-generated order id for the no-gateway developer flow. Mirrors
    Razorpay's ``order_<hex>`` shape so the frontend treats both identically."""
    return f"order_dev{uuid.uuid4().hex[:18]}"


# ---------------------------------------------------------------------------
# Starting checkout
# ---------------------------------------------------------------------------

def _reusable_payment(user, *, kind, target, amount: Decimal, gateway) -> Payment | None:
    """The user's most recent still-CREATED payment for the same item, amount
    and gateway, if it's younger than PAYMENT_REUSE_WINDOW (else None)."""
    return (
        Payment.objects.filter(
            user=user,
            kind=kind,
            book=target if kind == Payment.Kind.BOOK else None,
            collection=target if kind == Payment.Kind.COLLECTION else None,
            amount=amount,
            gateway=gateway,
            status=Payment.Status.CREATED,
            created_at__gte=timezone.now() - PAYMENT_REUSE_WINDOW,
        )
        .order_by("-created_at")
        .first()
    )


def _create_payment(user, *, kind, target, amount: Decimal, notes: dict) -> Payment:
    """Create the gateway order (real or dev) and the matching Payment row.

    A reload of the checkout page (or a retry) within PAYMENT_REUSE_WINDOW
    returns the existing CREATED payment rather than leaving a trail of
    abandoned rows and orphan gateway orders.
    """
    if payments.gateway_configured():
        gateway = Payment.Gateway.RAZORPAY
    elif payments.dev_checkout_allowed():
        gateway = Payment.Gateway.DEV
    else:
        # No keys AND dev checkout disabled — refuse rather than grant for free.
        raise CheckoutError("Online payments are not available right now.", "unavailable")

    existing = _reusable_payment(user, kind=kind, target=target, amount=amount, gateway=gateway)
    if existing is not None:
        logger.info(
            "Re-using payment %s (%s) for user=%s %s=%s",
            existing.pk, existing.gateway_order_id, user.id, kind, target.id,
        )
        return existing

    if gateway == Payment.Gateway.RAZORPAY:
        # Razorpay receipts are capped at 40 chars — keep this reference short.
        receipt = f"{kind[:4]}-{target.id}-u{user.id}"[:40]
        order = payments.create_order(amount, receipt=receipt, notes=notes)
        order_id = order["id"]
    else:
        order_id = _new_dev_order_id()
        logger.warning(
            "Creating DEV payment (no real charge) for user=%s %s=%s",
            user.id, kind, target.id,
        )

    return Payment.objects.create(
        user=user,
        kind=kind,
        book=target if kind == Payment.Kind.BOOK else None,
        collection=target if kind == Payment.Kind.COLLECTION else None,
        amount=amount,
        currency=payments.currency(),
        gateway=gateway,
        gateway_order_id=order_id,
    )


def _grant_free(user, *, kind, target) -> Payment:
    """Grant a price-0 item outright: a PAID ``FREE`` payment (amount 0, no
    gateway) plus the ownership row, in one transaction. Keeps free items on
    the same Payment/Purchase rails as paid ones so the library, receipts and
    stats need no special case."""
    with transaction.atomic():
        payment = Payment.objects.create(
            user=user,
            kind=kind,
            book=target if kind == Payment.Kind.BOOK else None,
            collection=target if kind == Payment.Kind.COLLECTION else None,
            amount=Decimal("0"),
            currency=payments.currency(),
            gateway=Payment.Gateway.FREE,
            status=Payment.Status.PAID,
            gateway_order_id=f"order_free{uuid.uuid4().hex[:18]}",
            gateway_payment_id=f"pay_free_{uuid.uuid4().hex[:12]}",
        )
        _grant(payment)
    logger.info(
        "Payment %s FREE; granted %s to user=%s",
        payment.pk, payment.description, user.id,
    )
    return payment


def start_book_checkout(user, book) -> Payment:
    """Validate and begin checkout for a single book. Returns the Payment —
    already PAID (gateway ``FREE``) when the book costs nothing."""
    if user_can_read(user, book):
        # Already bought it, or it's free to them via an open collection.
        raise CheckoutError("You already have access to this book.", "owned")
    if not book.is_published:
        raise CheckoutError("This book isn't available.", "unavailable_item")
    if not book.in_stock:
        raise CheckoutError("This book is currently unavailable.", "unavailable_item")
    price = Decimal(book.price)
    if price == 0:
        return _grant_free(user, kind=Payment.Kind.BOOK, target=book)
    if price < 0:
        raise CheckoutError("This book isn't for sale.", "not_for_sale")
    return _create_payment(
        user,
        kind=Payment.Kind.BOOK,
        target=book,
        amount=price,
        notes={"kind": "book", "book_id": book.id, "user_id": user.id},
    )


def start_collection_checkout(user, collection) -> Payment:
    """Validate and begin checkout for a whole collection. Returns the Payment."""
    if not collection.is_published:
        raise CheckoutError("This collection isn't available.", "unavailable_item")
    if collection.is_open:
        raise CheckoutError("This collection is free — no purchase needed.", "free")
    if user.is_staff or CollectionPurchase.objects.filter(
        user=user, collection=collection
    ).exists():
        raise CheckoutError("You already own this collection.", "owned")
    price = Decimal(collection.price)
    if price <= 0:
        raise CheckoutError("This collection isn't sold as a bundle.", "not_for_sale")
    return _create_payment(
        user,
        kind=Payment.Kind.COLLECTION,
        target=collection,
        amount=price,
        notes={"kind": "collection", "collection_id": collection.id, "user_id": user.id},
    )


# ---------------------------------------------------------------------------
# Completing payment -> granting ownership (atomic + idempotent)
# ---------------------------------------------------------------------------

def _grant(payment: Payment) -> None:
    """Create the ownership row for a PAID payment. Idempotent via get_or_create
    on the (user, book/collection) unique constraint."""
    if payment.kind == Payment.Kind.BOOK and payment.book_id:
        Purchase.objects.get_or_create(
            user=payment.user,
            book=payment.book,
            defaults={"price_paid": payment.amount},
        )
    elif payment.kind == Payment.Kind.COLLECTION and payment.collection_id:
        CollectionPurchase.objects.get_or_create(
            user=payment.user,
            collection=payment.collection,
            defaults={"price_paid": payment.amount},
        )


def _credit_publishers(payment: Payment) -> None:
    """Write the publisher earnings for a PAID payment. A bookkeeping bug here
    must never undo or block the buyer's purchase, so it runs in a savepoint and
    is only logged; ``record_sale`` is idempotent, so a later retry fills it in."""
    try:
        with transaction.atomic():
            publishing.record_sale(payment)
    except Exception:
        logger.exception("Could not record publisher earnings for payment %s", payment.pk)


def complete_payment(
    payment: Payment, *, gateway_payment_id: str = "", signature: str = ""
) -> Payment:
    """Mark ``payment`` PAID and grant ownership, in one transaction.

    Safe to call more than once for the same payment (browser verify + webhook):
    the row is locked with ``select_for_update`` and, if it's already PAID, we
    return immediately without re-granting. Returns the refreshed Payment.
    """
    with transaction.atomic():
        locked = Payment.objects.select_for_update().get(pk=payment.pk)
        if locked.status == Payment.Status.PAID:
            # Already granted - nothing to do (and no second receipt). Re-running
            # the (idempotent) ledger write heals a sale whose first attempt failed.
            _credit_publishers(locked)
            return locked
        if gateway_payment_id:
            locked.gateway_payment_id = gateway_payment_id
        if signature:
            locked.gateway_signature = signature
        locked.status = Payment.Status.PAID
        locked.error_message = ""
        locked.save(
            update_fields=[
                "gateway_payment_id",
                "gateway_signature",
                "status",
                "error_message",
                "updated_at",
            ]
        )
        _grant(locked)
        _credit_publishers(locked)
    logger.info(
        "Payment %s PAID via %s; granted %s to user=%s",
        locked.pk, locked.gateway, locked.description, locked.user_id,
    )
    # Only reached on the transition to PAID, so verify + webhook can't both mail.
    emails.send_order_receipt(locked)
    return locked


def mark_failed(payment: Payment, message: str = "") -> Payment:
    """Record a failed/cancelled payment (no ownership granted)."""
    if payment.status == Payment.Status.PAID:
        return payment  # never downgrade a paid payment
    payment.status = Payment.Status.FAILED
    payment.error_message = (message or "")[:300]
    payment.save(update_fields=["status", "error_message", "updated_at"])
    logger.info("Payment %s marked FAILED: %s", payment.pk, message)
    return payment


def _revoke(payment: Payment) -> None:
    """Take back the ownership row a payment created (the inverse of _grant)."""
    if payment.kind == Payment.Kind.BOOK and payment.book_id:
        Purchase.objects.filter(user=payment.user, book=payment.book).delete()
    elif payment.kind == Payment.Kind.COLLECTION and payment.collection_id:
        CollectionPurchase.objects.filter(
            user=payment.user, collection=payment.collection
        ).delete()


def mark_refunded(payment: Payment, *, refunded_paise: int | None = None) -> Payment:
    """Record that the gateway returned the money (``refund.processed``).

    Only a PAID (or already REFUNDED) payment can be refunded; a CREATED or
    FAILED one never took money, so the event is logged and ignored.

    A **full** refund also withdraws access (setting ``REFUND_REVOKES_ACCESS``,
    default on) — otherwise a buyer could be refunded and keep the book. A
    partial refund, or one whose amount the gateway didn't report
    (``refunded_paise`` is None), keeps access and is left for ops to judge.
    """
    if payment.status == Payment.Status.REFUNDED:
        return payment  # idempotent: webhooks may be redelivered
    if payment.status != Payment.Status.PAID:
        logger.warning(
            "Ignoring refund for payment %s in status %s (nothing was charged)",
            payment.pk, payment.status,
        )
        return payment

    full = (
        refunded_paise is not None
        and refunded_paise >= payments.to_paise(payment.amount)
    )
    revoke = full and getattr(settings, "REFUND_REVOKES_ACCESS", True)
    with transaction.atomic():
        if revoke:
            _revoke(payment)
        # A partial refund leaves the payment PAID: the buyer still owns the item.
        if full:
            payment.status = Payment.Status.REFUNDED
            payment.save(update_fields=["status", "updated_at"])
            # The publisher doesn't keep money the buyer got back, whether or
            # not access is revoked.
            publishing.reverse_sale(payment)
    logger.info(
        "Payment %s refund processed (%s): %s",
        payment.pk, payment.gateway_payment_id,
        "access revoked" if revoke
        else "access kept pending ops review" if full
        else "partial/unknown amount, left PAID",
    )
    return payment
