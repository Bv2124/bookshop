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
from decimal import Decimal

from django.db import transaction

from . import payments
from .access import user_can_read
from .models import (
    CollectionPurchase,
    Payment,
    Purchase,
)

logger = logging.getLogger("store.payments")


class CheckoutError(Exception):
    """A business-rule failure when starting checkout (already owned, free item,
    not for sale, gateway unavailable). The view maps ``code`` to an HTTP status:

        "owned" / "free" / "not_for_sale" / "invalid" -> 400 Bad Request
        "unavailable"                                  -> 503 Service Unavailable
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

def _create_payment(user, *, kind, target, amount: Decimal, notes: dict) -> Payment:
    """Create the gateway order (real or dev) and the matching Payment row."""
    if payments.gateway_configured():
        # Razorpay receipts are capped at 40 chars — keep this reference short.
        receipt = f"{kind[:4]}-{target.id}-u{user.id}"[:40]
        order = payments.create_order(amount, receipt=receipt, notes=notes)
        order_id = order["id"]
        gateway = Payment.Gateway.RAZORPAY
    elif payments.dev_checkout_allowed():
        order_id = _new_dev_order_id()
        gateway = Payment.Gateway.DEV
        logger.warning(
            "Creating DEV payment (no real charge) for user=%s %s=%s",
            user.id, kind, target.id,
        )
    else:
        # No keys AND dev checkout disabled — refuse rather than grant for free.
        raise CheckoutError("Online payments are not available right now.", "unavailable")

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


def start_book_checkout(user, book) -> Payment:
    """Validate and begin checkout for a single book. Returns the Payment."""
    if user_can_read(user, book):
        # Already bought it, or it's free to them via an open collection.
        raise CheckoutError("You already have access to this book.", "owned")
    price = Decimal(book.price)
    if price <= 0:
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
            return locked  # already granted — nothing to do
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
    logger.info(
        "Payment %s PAID via %s; granted %s to user=%s",
        locked.pk, locked.gateway, locked.description, locked.user_id,
    )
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
