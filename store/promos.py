"""Promo codes: working out what a code is worth for one item, and who may use it.

Design rules
------------
* The server always recomputes the discount from the catalogue price and the code
  (``quote``); a client never sends or influences an amount.
* ``Payment.amount`` is what is actually charged (original - discount). The
  discount and code are stored alongside, so earnings, refunds and the gateway's
  amount check all work off the paid figure.
* A redemption is only *recorded* when the payment completes
  (``record_redemption``, called from ``commerce.complete_payment``). To stop a
  limited code being over-issued by simultaneous checkouts, started-but-unpaid
  payments that used the code in the last ``RESERVATION_WINDOW`` also count
  against its limits while a new order is being created (``reserve`` runs inside a
  transaction that locks the code row).
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.utils import timezone

from .models import Payment, PromoCode, PromoRedemption

CENT = Decimal("0.01")

# How long a CREATED (unpaid) payment holds a slot of a limited promo code.
RESERVATION_WINDOW = timedelta(hours=1)


class PromoError(Exception):
    """The code can't be used here. ``code`` is a stable machine reason:

    invalid | not_started | expired | used_up | not_applicable | already_used |
    min_amount
    """

    def __init__(self, message: str, code: str = "invalid"):
        super().__init__(message)
        self.message = message
        self.code = code


@dataclass(frozen=True)
class Quote:
    promo: PromoCode
    original: Decimal
    discount: Decimal
    final: Decimal


def money(value) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def normalize(code) -> str:
    return str(code or "").strip().upper()


def find(code) -> PromoCode | None:
    code = normalize(code)
    if not code:
        return None
    return PromoCode.objects.filter(code__iexact=code).first()


def _reserved(promo, *, exclude_user=None, exclude_target=None):
    """Unpaid payments that currently hold a slot of ``promo``."""
    qs = Payment.objects.filter(
        promo=promo,
        status=Payment.Status.CREATED,
        created_at__gte=timezone.now() - RESERVATION_WINDOW,
    )
    if exclude_user is not None and exclude_target is not None:
        kind, target = exclude_target
        # The same user re-trying the same item re-uses that payment: it is not a
        # second use of the code.
        qs = qs.exclude(
            user=exclude_user,
            kind=kind,
            **({"book": target} if kind == Payment.Kind.BOOK else {"collection": target}),
        )
    return qs


def discount_for(promo: PromoCode, original: Decimal) -> Decimal:
    """The money taken off ``original`` (never more than the price itself)."""
    original = money(original)
    if promo.percent_off is not None:
        off = money(original * Decimal(promo.percent_off) / Decimal(100))
    else:
        off = money(promo.amount_off or 0)
    return min(max(off, Decimal("0.00")), original)


def quote(user, code, *, kind: str, target, original) -> Quote:
    """Validate ``code`` for buying ``target`` (a Book or Collection) at the
    catalogue price ``original`` and return what it is worth. Raises PromoError."""
    promo = find(code)
    if promo is None or not promo.active:
        raise PromoError("That code isn't valid.", "invalid")
    now = timezone.now()
    if promo.valid_from and now < promo.valid_from:
        raise PromoError("That code isn't active yet.", "not_started")
    if promo.valid_until and now >= promo.valid_until:
        raise PromoError("That code has expired.", "expired")

    if promo.max_redemptions is not None:
        used = promo.redemptions.count() + _reserved(
            promo, exclude_user=user, exclude_target=(kind, target)
        ).count()
        if used >= promo.max_redemptions:
            raise PromoError("That code has been fully used.", "used_up")

    if promo.book_id and not (kind == Payment.Kind.BOOK and promo.book_id == target.pk):
        raise PromoError("That code isn't valid for this item.", "not_applicable")
    if promo.collection_id and not (
        kind == Payment.Kind.COLLECTION and promo.collection_id == target.pk
    ):
        raise PromoError("That code isn't valid for this item.", "not_applicable")
    if promo.applies_to == PromoCode.AppliesTo.BOOKS and kind != Payment.Kind.BOOK:
        raise PromoError("That code only works on single books.", "not_applicable")
    if promo.applies_to == PromoCode.AppliesTo.COLLECTIONS and kind != Payment.Kind.COLLECTION:
        raise PromoError("That code only works on collections.", "not_applicable")

    original = money(original)
    if original <= 0:
        raise PromoError("This item is free - no code needed.", "not_applicable")
    if promo.min_amount is not None and original < promo.min_amount:
        raise PromoError(
            f"This code needs an item priced at {promo.min_amount} or more.", "min_amount"
        )

    if user is not None and promo.per_user_limit:
        mine = promo.redemptions.filter(user=user).count() + _reserved(
            promo, exclude_user=user, exclude_target=(kind, target)
        ).filter(user=user).count()
        if mine >= promo.per_user_limit:
            raise PromoError("You've already used that code.", "already_used")

    discount = discount_for(promo, original)
    return Quote(promo=promo, original=original, discount=discount, final=original - discount)


@transaction.atomic
def reserve(user, code, *, kind: str, target, original) -> Quote:
    """``quote`` under a lock on the code row, so two checkouts racing for the last
    slot of a limited code can't both pass. Call inside the transaction that also
    creates the Payment (the lock is held until it commits)."""
    promo = find(code)
    if promo is not None:
        # No-op on SQLite (writes are serialised anyway); a row lock on PostgreSQL.
        PromoCode.objects.select_for_update().filter(pk=promo.pk).first()
    return quote(user, code, kind=kind, target=target, original=original)


def record_redemption(payment: Payment) -> PromoRedemption | None:
    """Count a completed payment's promo use. Idempotent (one row per payment);
    called inside ``complete_payment``'s transaction on the PAID transition."""
    if not payment.promo_id:
        return None
    PromoCode.objects.select_for_update().filter(pk=payment.promo_id).first()
    redemption, _ = PromoRedemption.objects.get_or_create(
        payment=payment,
        defaults={
            "promo_id": payment.promo_id,
            "user_id": payment.user_id,
            "amount_discounted": payment.discount_amount or Decimal("0.00"),
        },
    )
    return redemption
