"""Seed demo collections (themed bundles) from the existing catalogue.

Run after seed_demo.py / seed_videos.py:
    python manage.py shell -c "exec(open('seed_collections.py').read())"

Idempotent: matches collections by title. Books are assigned from whatever is
already in the catalogue (slices of the book list), so it works regardless of
exactly which demo books exist.
"""
from store.models import Book, Collection, CollectionItem

# Published books only: hidden QA/test titles must not end up inside a bundle.
books = list(Book.objects.filter(is_published=True).order_by("title"))
if not books:
    print("No books in the catalogue — run seed_demo.py first.")
else:
    def pick(start, n):
        # Wrap around so every collection gets books even on a small catalogue.
        return [books[(start + i) % len(books)] for i in range(min(n, len(books)))]

    DEMO = [
        {
            "title": "1 Year MBA",
            "tagline": "Master modern business - one book a month.",
            "description": "A year-long reading path through strategy, habits, and "
            "big-picture thinking. Buy the whole bundle and read everything.",
            "price": "49.99",
            "is_open": False,
            "is_featured": True,
            "promo_video_url": "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
            "books": pick(0, 12),
        },
        {
            "title": "Software Engineer in a Week",
            "tagline": "From fundamentals to shipping - a crash course shelf.",
            "description": "Seven focused reads to level up fast.",
            "price": "29.99",
            "is_open": False,
            "is_featured": True,
            "promo_video_url": "",
            "books": pick(4, 7),
        },
        {
            "title": "Be Positive",
            "tagline": "Free reads to reset your mindset.",
            "description": "An open, free collection - read any title, no purchase.",
            "price": "0",
            "is_open": True,
            "is_featured": True,
            "promo_video_url": "",
            "books": pick(2, 6),
        },
    ]

    created = 0
    for spec in DEMO:
        chosen = spec.pop("books")
        collection, was_created = Collection.objects.get_or_create(
            title=spec["title"], defaults=spec
        )
        # Always (re)set membership so re-runs reflect the current catalogue.
        collection.items.all().delete()
        CollectionItem.objects.bulk_create(
            [
                CollectionItem(collection=collection, book=b, position=i)
                for i, b in enumerate(chosen)
            ]
        )
        if was_created:
            created += 1

    print(
        f"Collections seeded: created {created} new "
        f"(total now {Collection.objects.count()})."
    )
