"""Seed demo catalogue data so the home page shelves look populated.

Run with:  python manage.py shell -c "exec(open('seed_demo.py').read())"
Idempotent: re-running won't create duplicates (matches on title).
"""
from datetime import date

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile

from store.covers import render_book_cover
from store.models import Author, Book, Purchase, Review

User = get_user_model()

# Covers are rendered by the shared "Duskbind" generator (store/covers.py); the
# per-row ``color`` below is legacy and ignored — the hue is derived from the
# title so covers are deterministic and consistent with `manage.py seed_covers`.

DEMO = [
    ("The Midnight Library", "Matt Haig", "12.99", (88, 86, 214), True, True, 5),
    ("Atomic Habits", "James Clear", "16.50", (255, 149, 0), True, True, 5),
    ("Project Hail Mary", "Andy Weir", "14.00", (52, 199, 89), True, False, 4),
    ("Dune", "Frank Herbert", "9.99", (191, 90, 30), True, True, 5),
    ("The Pragmatic Programmer", "Andrew Hunt", "29.99", (10, 132, 255), True, False, 4),
    ("Educated", "Tara Westover", "11.25", (175, 82, 222), False, True, 4),
    ("Sapiens", "Yuval Noah Harari", "13.75", (255, 59, 48), True, True, 5),
    ("The Silent Patient", "Alex Michaelides", "8.50", (48, 176, 199), True, False, 3),
]

reviewer, _ = User.objects.get_or_create(
    username="bookworm", defaults={"email": "bookworm@example.com"}
)

pdf_bytes = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"
audio_bytes = b"ID3" + b"\x00" * 4000

# Short, original blurbs. Rows created earlier got a generic template line
# ("<title> - a standout pick, ..."); those are upgraded below, while any
# description someone has edited by hand is left alone.
DESCRIPTIONS = {
    "The Midnight Library": "Between life and death sits a library where every book is a life you might have lived. A warm, clever novel about regret, choice and second chances.",
    "Atomic Habits": "Small changes, remarkable results. A practical guide to building good habits, breaking bad ones and getting 1% better every day.",
    "Project Hail Mary": "A lone astronaut wakes up with no memory and one impossible job: save the Earth. Funny, tense, big-hearted science fiction.",
    "Dune": "On the desert planet Arrakis, a young heir is caught in a war over the most valuable substance in the universe. The classic of epic science fiction.",
    "The Pragmatic Programmer": "Timeless, hands-on advice for writing better software and building a career you are proud of, from estimates to debugging to teamwork.",
    "Educated": "A memoir of growing up off the grid in rural Idaho, and of the hard, hopeful road from no schooling at all to a PhD.",
    "Sapiens": "How one species came to rule the world: a brisk, provocative tour of 70,000 years of human history.",
    "The Silent Patient": "A painter shoots her husband and then never speaks again. A psychotherapist sets out to learn why. A twisty psychological thriller.",
}
TEMPLATE_SUFFIX = " - a standout pick, now available to read and listen online."

created = 0
for title, author_name, price, color, has_pdf, has_audio, rating in DEMO:
    author, _ = Author.objects.get_or_create(name=author_name)
    book, was_created = Book.objects.get_or_create(
        title=title,
        defaults=dict(
            author=author,
            price=price,
            published=date(2021, 1, 1),
            description=DESCRIPTIONS.get(title, f"{title}, ready to read and listen to online."),
            is_published=True,
            page_count=180,
            audio_duration=3600 if has_audio else None,
        ),
    )
    if not was_created and book.description == f"{title}{TEMPLATE_SUFFIX}" and title in DESCRIPTIONS:
        book.description = DESCRIPTIONS[title]
        book.save(update_fields=["description"])
    if was_created:
        created += 1
        book.cover_image.save("cover.webp", render_book_cover(title, author_name), save=False)
        if has_pdf:
            book.pdf_file.save("book.pdf", ContentFile(pdf_bytes), save=False)
        if has_audio:
            book.audio_file.save("book.mp3", ContentFile(audio_bytes), save=False)
        book.save()
        # Seed a rating so "Top rated" has data.
        Review.objects.get_or_create(
            user=reviewer, book=book,
            defaults=dict(rating=rating, comment="Highly recommend."),
        )

print(f"Seed complete: created {created} new books (total now {Book.objects.count()}).")
