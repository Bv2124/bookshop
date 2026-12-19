"""Per-book numbers that book cards need, computed for MANY books in a few queries.

Used by every view that serializes a list of books so the card fields added for
social proof / saving for later (``review_count``, ``readers_count``,
``in_wishlist``, ``category``) never cost a query per row. The views put the
result in the serializer context (see ``BookListSerializer``)."""
from __future__ import annotations

from django.core.cache import cache
from django.db.models import Avg, Count
from django.db.models.signals import post_delete, post_save

from .models import Category, Purchase, Review, WishlistItem


def book_extras(user, book_ids, review_counts=None) -> dict:
    """{"review_counts", "readers_counts", "wishlist_ids"} for ``book_ids``: small
    GROUP BY / IN queries. (Categories are looked up lazily and cached: see
    ``category_map``.)
    Pass ``review_counts`` when the caller already has them (the catalogue list
    gets them from its rating annotation) to skip that query."""
    ids = list(set(book_ids))
    readers_counts: dict = {}
    wishlist_ids: set = set()
    if review_counts is None:
        review_counts = {}
        if ids:
            review_counts = {
                row["book_id"]: row["n"]
                for row in Review.objects.filter(book_id__in=ids)
                .order_by()
                .values("book_id")
                .annotate(n=Count("id"))
            }
    if ids:
        readers_counts = {
            row["book_id"]: row["n"]
            for row in Purchase.objects.filter(book_id__in=ids)
            .order_by()
            .values("book_id")
            .annotate(n=Count("id"))
        }
        if user is not None and getattr(user, "is_authenticated", False):
            wishlist_ids = set(
                WishlistItem.objects.filter(user=user, book_id__in=ids).values_list(
                    "book_id", flat=True
                )
            )
    return {
        "review_counts": review_counts,
        "readers_counts": readers_counts,
        "wishlist_ids": wishlist_ids,
    }


CATEGORY_CACHE_KEY = "store:category-map:v1"


def category_map() -> dict:
    """{id: {"id", "name", "slug"}} for every category. A handful of rows, cached
    for a minute and dropped whenever a category is saved or deleted."""
    cached = cache.get(CATEGORY_CACHE_KEY)
    if cached is None:
        cached = {
            c.id: {"id": c.id, "name": c.name, "slug": c.slug} for c in Category.objects.all()
        }
        cache.set(CATEGORY_CACHE_KEY, cached, 60)
    return cached


def _forget_categories(**kwargs):
    cache.delete(CATEGORY_CACHE_KEY)


post_save.connect(_forget_categories, sender=Category, dispatch_uid="category-cache-save")
post_delete.connect(_forget_categories, sender=Category, dispatch_uid="category-cache-delete")


def ratings_and_counts(book_ids) -> tuple[dict, dict]:
    """({book_id: average rating (1dp)}, {book_id: review count}) in ONE query."""
    avg, counts = {}, {}
    for row in (
        Review.objects.filter(book_id__in=list(book_ids))
        .order_by()
        .values("book_id")
        .annotate(avg=Avg("rating"), n=Count("id"))
    ):
        avg[row["book_id"]] = round(row["avg"], 1)
        counts[row["book_id"]] = row["n"]
    return avg, counts
