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

from . import emails, payments, pricing, promos, publishing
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

def _reusable_payment(
    user, *, kind, target, amount: Decimal, gateway, promo=None
) -> Payment | None:
    """The user's most recent still-CREATED payment for the same item, amount,
    gateway and promo code, if it's younger than PAYMENT_REUSE_WINDOW (else None)."""
    return (
        Payment.objects.filter(
            user=user,
            kind=kind,
            book=target if kind == Payment.Kind.BOOK else None,
            collection=target if kind == Payment.Kind.COLLECTION else None,
            amount=amount,
            gateway=gateway,
            promo=promo,
            status=Payment.Status.CREATED,
            created_at__gte=timezone.now() - PAYMENT_REUSE_WINDOW,
        )
        .order_by("-created_at")
        .first()
    )


def _create_payment(
    user, *, kind, target, amount: Decimal, notes: dict, quote=None
) -> Payment:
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

    promo = quote.promo if quote is not None else None
    existing = _reusable_payment(
        user, kind=kind, target=target, amount=amount, gateway=gateway, promo=promo
    )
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
        **_promo_fields(quote),
    )


def _promo_fields(quote) -> dict:
    if quote is None:
        return {}
    return {
        "promo": quote.promo,
        "promo_code": quote.promo.code,
        "discount_amount": quote.discount,
    }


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


def _start_paid(user, *, kind, target, price: Decimal, notes: dict, promo_code=None) -> Payment:
    """Create the payment for a priced item, applying ``promo_code`` if given.

    The amount charged is recomputed here from the catalogue price and the code -
    never taken from the client. A code that takes the price to 0 skips the gateway
    (no zero-amount order) and completes on the spot, like a free item."""
    if not promo_code:
        return _create_payment(user, kind=kind, target=target, amount=price, notes=notes)
    # One transaction: the promo row stays locked from the limit check until the
    # payment exists, so concurrent checkouts can't both take the last slot.
    with transaction.atomic():
        try:
            quote = promos.reserve(user, promo_code, kind=kind, target=target, original=price)
        except promos.PromoError as exc:
            raise CheckoutError(exc.message, f"promo_{exc.code}") from exc
        notes = {**notes, "promo": quote.promo.code}
        if quote.final > 0:
            return _create_payment(
                user, kind=kind, target=target, amount=quote.final, notes=notes, quote=quote
            )
        payment = Payment.objects.create(
            user=user,
            kind=kind,
            book=target if kind == Payment.Kind.BOOK else None,
            collection=target if kind == Payment.Kind.COLLECTION else None,
            amount=Decimal("0.00"),
            currency=payments.currency(),
            gateway=Payment.Gateway.FREE,
            gateway_order_id=f"order_free{uuid.uuid4().hex[:18]}",
            **_promo_fields(quote),
        )
    return complete_payment(payment, gateway_payment_id=f"pay_free_{uuid.uuid4().hex[:12]}")


def start_book_checkout(user, book, promo_code=None) -> Payment:
    """Validate and begin checkout for a single book. Returns the Payment —
    already PAID (gateway ``FREE``) when the book costs nothing (or a promo code
    makes it free)."""
    if user_can_read(user, book):
        # Already bought it, or it's free to them via an open collection.
        raise CheckoutError("You already have access to this book.", "owned")
    if not book.is_published:
        raise CheckoutError("This book isn't available.", "unavailable_item")
    if not book.in_stock:
        raise CheckoutError("This book is currently unavailable.", "unavailable_item")
    price = Decimal(book.price)
    if price == 0:
        if promo_code:
            raise CheckoutError("This book is free - no code needed.", "promo_not_applicable")
        return _grant_free(user, kind=Payment.Kind.BOOK, target=book)
    if price < 0:
        raise CheckoutError("This book isn't for sale.", "not_for_sale")
    return _start_paid(
        user,
        kind=Payment.Kind.BOOK,
        target=book,
        price=price,
        notes={"kind": "book", "book_id": book.id, "user_id": user.id},
        promo_code=promo_code,
    )


def start_collection_checkout(user, collection, promo_code=None) -> Payment:
    """Validate and begin checkout for a whole collection. Returns the Payment."""
    if not collection.is_published:
        raise CheckoutError("This collection isn't available.", "unavailable_item")
    if collection.is_open:
        raise CheckoutError("This collection is free — no purchase needed.", "free")
    if user.is_staff or CollectionPurchase.objects.filter(
        user=user, collection=collection
    ).exists():
        raise CheckoutError("You already own this collection.", "owned")
    if Decimal(collection.price) <= 0:
        raise CheckoutError("This collection isn't sold as a bundle.", "not_for_sale")
    # "Complete the collection": books the user already owns come off the bundle
    # price (store/pricing.py). This server-side quote is the amount charged and
    # stored on the Payment, which verify/webhook then grant from as-is.
    quote = pricing.collection_quote(user, collection)
    if quote.owns_all:
        raise CheckoutError(
            "You already own every book in this collection.", "owned_all_books"
        )
    price = quote.price
    return _start_paid(
        user,
        kind=Payment.Kind.COLLECTION,
        target=collection,
        price=price,
        notes={"kind": "collection", "collection_id": collection.id, "user_id": user.id},
        promo_code=promo_code,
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
        if locked.status == Payment.Status.REFUNDED:
            # A replayed verify call or a late webhook must never hand the item
            # back to someone who has had their money returned.
            logger.warning("Ignoring completion of refunded payment %s", locked.pk)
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
        # Count the promo use now, in the same transaction as the PAID flip: the
        # "already PAID" early return above is what keeps verify + webhook from
        # counting it twice.
        promos.record_redemption(locked)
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
    if payment.status in (Payment.Status.PAID, Payment.Status.REFUNDED):
        return payment  # never downgrade: REFUNDED -> FAILED could be re-completed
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
