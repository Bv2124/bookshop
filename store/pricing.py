""""Complete the collection" pricing — the single source of truth for what a
paid collection costs a particular user.

A reader who already owns some of a bundle's books shouldn't pay for them a
second time, so the bundle price is prorated by the catalogue value of the books
they still lack::

    price_for_user = bundle_price * value(books not owned) / value(all books)

rounded half-up to the paisa and clamped to ``[0, bundle_price]``. When every
book in the bundle is individually free (value 0) the proration falls back to a
plain count, the same rule the publisher ledger uses to split such a bundle.

Anonymous users, staff, users who own nothing, open (free) collections and
collections not sold as a bundle (price 0) all simply get the bundle price.
Checkout (store/commerce.py) charges exactly this amount; the collection detail
serializer shows it as ``price_for_you``.
"""
from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")
ZERO = Decimal("0.00")


@dataclass(frozen=True)
class CollectionQuote:
    price: Decimal          # what this user pays for the bundle
    bundle_price: Decimal   # the list price
    owned_count: int        # books in the bundle the user can already read
    book_count: int         # books in the bundle

    @property
    def owns_all(self) -> bool:
        return self.book_count > 0 and self.owned_count >= self.book_count


def _money(value) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def owned_in_collection(user, collection, books, *, before=None) -> set:
    """Ids of ``books`` the user can read *without* ``collection`` itself.

    Mirrors :func:`store.access.owned_book_ids` but ignores any purchase of
    ``collection`` (so it still answers "what did they own beforehand?" once the
    bundle is bought). ``before`` limits direct and other-collection purchases
    to those made earlier — used when splitting a settled payment."""
    from .models import Book, CollectionItem, Purchase

    ids = {b.id for b in books}
    if not ids or not user or not user.is_authenticated:
        return set()
    owned = set(
        Book.objects.filter(id__in=ids, publisher__user=user).values_list("id", flat=True)
    )
    purchases = Purchase.objects.filter(user=user, book_id__in=ids)
    other_bundles = CollectionItem.objects.filter(
        book_id__in=ids, collection__purchases__user=user
    ).exclude(collection=collection)
    if before is not None:
        purchases = purchases.filter(purchased_at__lt=before)
        other_bundles = other_bundles.filter(collection__purchases__purchased_at__lt=before)
    owned |= set(purchases.values_list("book_id", flat=True))
    owned |= set(other_bundles.values_list("book_id", flat=True))
    owned |= set(
        CollectionItem.objects.filter(
            book_id__in=ids, collection__is_open=True, collection__is_published=True
        )
        .exclude(collection=collection)
        .values_list("book_id", flat=True)
    )
    return owned


def prorate(bundle_price: Decimal, books, owned_ids) -> Decimal:
    """The share of ``bundle_price`` covering the books not in ``owned_ids``."""
    bundle_price = Decimal(bundle_price)
    total = sum((Decimal(b.price) for b in books), ZERO)
    if total > 0:
        remaining = sum((Decimal(b.price) for b in books if b.id not in owned_ids), ZERO)
        share = bundle_price * remaining / total
    elif books:
        missing = sum(1 for b in books if b.id not in owned_ids)
        share = bundle_price * missing / len(books)
    else:
        share = bundle_price
    return min(max(_money(share), ZERO), _money(bundle_price))


def collection_quote(user, collection, books=None) -> CollectionQuote:
    """What ``collection`` costs ``user``. ``books`` may be passed in when the
    caller already has the collection's books loaded (saves a query)."""
    bundle_price = _money(collection.price or 0)
    if books is None:
        books = [
            item.book
            for item in collection.items.select_related("book").all()
        ]
    else:
        books = list(books)
    plain = CollectionQuote(bundle_price, bundle_price, 0, len(books))
    if (
        not user
        or not user.is_authenticated
        or user.is_staff
        or collection.is_open
        or bundle_price <= 0
    ):
        return plain
    owned = owned_in_collection(user, collection, books)
    if not owned:
        return plain
    return CollectionQuote(
        prorate(bundle_price, books, owned), bundle_price, len(owned), len(books)
    )
