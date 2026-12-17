"""Single source of truth for "can this user read this book?".

A book is readable when the user:
  * is staff (admins preview everything), OR
  * is the publisher who uploaded the book, OR
  * bought the book individually, OR
  * bought a collection that contains the book, OR
  * the book is in a published, free (``is_open``) collection.

Imports are done lazily inside the function to keep this module free of
import-order constraints (both views.py and serializers.py use it).
"""


def user_can_read(user, book) -> bool:
    if not user or not user.is_authenticated:
        return False
    if user.is_staff:
        return True

    from .models import Collection, CollectionPurchase, Purchase

    # A publisher can always open their own books (to check what they uploaded).
    if book.publisher_id and book.publisher.user_id == user.pk:
        return True
    if Purchase.objects.filter(user=user, book=book).exists():
        return True
    if CollectionPurchase.objects.filter(
        user=user, collection__items__book=book
    ).exists():
        return True
    if Collection.objects.filter(
        is_published=True, is_open=True, items__book=book
    ).exists():
        return True
    return False


def owned_book_ids(user, book_ids) -> set:
    """Bulk equivalent of ``user_can_read`` for many books at once.

    Returns the subset of ``book_ids`` the user may read, using a handful of
    queries total instead of ~3 per book — used when serializing a list of
    books (e.g. a collection's contents) to avoid an N+1.
    """
    ids = set(book_ids)
    if not ids or not user or not user.is_authenticated:
        return set()
    if user.is_staff:
        return ids

    from .models import Book, CollectionItem, Purchase

    owned = set(
        Book.objects.filter(id__in=ids, publisher__user=user).values_list(
            "id", flat=True
        )
    )
    owned |= set(
        Purchase.objects.filter(user=user, book_id__in=ids).values_list(
            "book_id", flat=True
        )
    )
    # Books reachable through a collection the user purchased.
    owned |= set(
        CollectionItem.objects.filter(
            book_id__in=ids, collection__purchases__user=user
        ).values_list("book_id", flat=True)
    )
    # Books in any published, free (open) collection.
    owned |= set(
        CollectionItem.objects.filter(
            book_id__in=ids, collection__is_open=True, collection__is_published=True
        ).values_list("book_id", flat=True)
    )
    return owned
