"""Seed demo catalogue data so the home page shelves look populated.

Run with:  python manage.py shell -c "exec(open('seed_demo.py').read())"
Idempotent: re-running won't create duplicates (matches on title).
"""
import io
from datetime import date

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from PIL import Image, ImageDraw, ImageFont

from store.models import Author, Book, Purchase, Review

User = get_user_model()


def make_cover(title, color):
    """Generate a simple 600x800 cover image with the title centered."""
    img = Image.new("RGB", (600, 800), color)
    draw = ImageDraw.Draw(img)
    # Subtle darker band at the bottom for text contrast.
    draw.rectangle([0, 620, 600, 800], fill=tuple(max(0, c - 40) for c in color))
    font = ImageFont.load_default(size=44)
    # Word-wrap the title.
    words, lines, line = title.split(), [], ""
    for w in words:
        test = (line + " " + w).strip()
        if draw.textlength(test, font=font) > 520:
            lines.append(line)
            line = w
        else:
            line = test
    lines.append(line)
    y = 660
    for ln in lines[:3]:
        draw.text((40, y), ln, fill="white", font=font)
        y += 50
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return ContentFile(buf.getvalue(), name="cover.png")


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

created = 0
for title, author_name, price, color, has_pdf, has_audio, rating in DEMO:
    author, _ = Author.objects.get_or_create(name=author_name)
    book, was_created = Book.objects.get_or_create(
        title=title,
        defaults=dict(
            author=author,
            price=price,
            published=date(2021, 1, 1),
            description=f"{title} - a standout pick, now available to read and listen online.",
            is_published=True,
            page_count=180,
            audio_duration=3600 if has_audio else None,
        ),
    )
    if was_created:
        created += 1
        book.cover_image.save("cover.png", make_cover(title, color), save=False)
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
