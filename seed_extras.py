"""Seed the two standalone demo books that aren't in seed_demo.py:

  * "Harry Potter" (a read + listen title)
  * "QA Streaming Book" (a small sample used to exercise the reader/player/
    purchase flow), by the demo imprint "Bookshop Studio".

Both are created with a real cover ("Duskbind" generator) and valid, playable
media (a multi-page PDF + a short audiobook), so they work end to end without
any follow-up script.

Run:  python manage.py shell -c "exec(open('seed_extras.py').read())"
Idempotent: matches on title; existing books are left untouched, and any
missing cover/PDF/audio is backfilled.
"""
import io
import math
import struct
import wave
from datetime import date

from django.core.files.base import ContentFile
from PIL import Image, ImageDraw, ImageFont

from store.covers import render_book_cover
from store.models import Author, Book

_BODY = (
    "This is a demo edition, made so you can try the Vaasi reader before you buy. "
    "Turn the page with the arrows or a swipe, highlight a line you like, and add a "
    "note to come back to later. Switch to the audiobook or the video edition at any "
    "time: your place follows you from one format to the next, on every device."
)


def _wrap(draw, text, font, max_w):
    words, lines, line = text.split(), [], ""
    for w in words:
        test = (line + " " + w).strip()
        if draw.textlength(test, font=font) > max_w:
            lines.append(line)
            line = w
        else:
            line = test
    lines.append(line)
    return lines


def _make_pdf(title, pages=10):
    title_font = ImageFont.load_default(size=46)
    body_font = ImageFont.load_default(size=26)
    images = []
    for i in range(1, pages + 1):
        im = Image.new("RGB", (820, 1100), "white")
        d = ImageDraw.Draw(im)
        if i == 1:
            d.text((60, 120), title, fill=(20, 20, 20), font=title_font)
            d.text((60, 200), "Demo edition", fill=(120, 120, 120), font=body_font)
        else:
            d.text((60, 70), title, fill=(150, 150, 150), font=body_font)
        y = 300 if i == 1 else 140
        for _ in range(8):
            for ln in _wrap(d, _BODY, body_font, 700):
                d.text((60, y), ln, fill=(40, 40, 40), font=body_font)
                y += 38
            y += 20
        d.text((380, 1040), str(i), fill=(120, 120, 120), font=body_font)
        images.append(im)
    buf = io.BytesIO()
    images[0].save(buf, format="PDF", save_all=True, append_images=images[1:])
    return ContentFile(buf.getvalue(), name="book.pdf"), pages


def _make_wav(seconds=45, freq=210, framerate=8000):
    buf = io.BytesIO()
    w = wave.open(buf, "wb")
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(framerate)
    frames = bytearray()
    for n in range(int(seconds * framerate)):
        amp = 2500 * (0.6 + 0.4 * math.sin(2 * math.pi * 0.3 * n / framerate))
        val = int(amp * math.sin(2 * math.pi * freq * n / framerate))
        frames += struct.pack("<h", val)
    w.writeframes(bytes(frames))
    w.close()
    return ContentFile(buf.getvalue(), name="book.wav"), seconds


BOOKS = [
    {
        "title": "Harry Potter",
        "author": "J.K. Rowling",
        "price": "24.99",
        "description": (
            "The boy who lived — the story that started it all, now available to "
            "read as an e-book or listen to as an audiobook in your browser."
        ),
    },
    {
        "title": "QA Streaming Book",
        "author": "Bookshop Studio",
        "price": "5.00",
        "description": (
            "A short sample title you can read in the browser or stream as audio — "
            "handy for trying out the reader, player, and purchase flow."
        ),
    },
]

created = 0
for spec in BOOKS:
    author, _ = Author.objects.get_or_create(name=spec["author"])
    book, was_created = Book.objects.get_or_create(
        title=spec["title"],
        defaults=dict(
            author=author,
            price=spec["price"],
            published=date(2021, 1, 1),
            description=spec["description"],
            is_published=True,
        ),
    )
    if was_created:
        created += 1
    # Backfill anything missing (works for both fresh creates and older rows).
    if not book.cover_image:
        book.cover_image.save(
            "cover.webp", render_book_cover(book.title, author.name), save=False
        )
    if not book.pdf_file:
        content, pages = _make_pdf(book.title)
        book.pdf_file.save("book.pdf", content, save=False)
        book.page_count = pages
    if not book.audio_file:
        content, secs = _make_wav()
        book.audio_file.save("book.wav", content, save=False)
        book.audio_duration = secs
    book.save()

# "QA Streaming Book" exists to exercise the reader/player locally. It must never
# show on the public storefront (it read as test data on the live site), so it is
# kept unpublished, including rows created by older versions of this script.
hidden = Book.objects.filter(title="QA Streaming Book", is_published=True).update(is_published=False)
if hidden:
    print("Unpublished the internal QA Streaming Book.")

print(
    f"Extras seeded: created {created} new "
    f"(Harry Potter, QA Streaming Book; total books now {Book.objects.count()})."
)
