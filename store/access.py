"""Single source of truth for "can this user read this book?".

A book is readable when the user:
  * is staff (admins preview everything), OR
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
