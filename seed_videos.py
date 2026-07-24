"""Seed the Google sample videos as video books (external URLs, no download).

Run:  python manage.py shell -c "exec(open('seed_videos.py').read())"
Idempotent: matches on title.
"""
import re

from store.covers import render_book_cover
from store.models import Author, Book

BASE = "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/"

# filename -> (author, price, cover color)
VIDEOS = {
    "BigBuckBunny.mp4": ("Blender Foundation", "4.99", (255, 149, 0)),
    "ElephantsDream.mp4": ("Blender Foundation", "4.99", (88, 86, 214)),
    "Sintel.mp4": ("Blender Foundation", "5.99", (52, 120, 199)),
    "TearsOfSteel.mp4": ("Blender Foundation", "5.99", (191, 60, 60)),
    "ForBiggerBlazes.mp4": ("Google", "1.99", (255, 59, 48)),
    "ForBiggerEscapes.mp4": ("Google", "1.99", (52, 199, 89)),
    "ForBiggerFun.mp4": ("Google", "1.99", (175, 82, 222)),
    "ForBiggerJoyrides.mp4": ("Google", "1.99", (10, 132, 255)),
    "ForBiggerMeltdowns.mp4": ("Google", "1.99", (255, 45, 85)),
    "SubaruOutbackOnStreetAndDirt.mp4": ("Google", "2.99", (90, 120, 60)),
    "WeAreGoingOnBullrun.mp4": ("Google", "2.99", (40, 40, 60)),
    "WhatCarCanYouGetForAGrand.mp4": ("Google", "2.99", (200, 140, 30)),
}


def titleize(filename):
    name = filename.replace(".mp4", "")
    return re.sub(r"(?<!^)(?=[A-Z])", " ", name).strip()


from datetime import date

# Covers use the shared "Duskbind" renderer (store/covers.py). No play glyph is
# baked in — the storefront already overlays a play affordance on video cards.

created = 0
for filename, (author_name, price, color) in VIDEOS.items():
    title = titleize(filename)
    author, _ = Author.objects.get_or_create(name=author_name)
    book, was_created = Book.objects.get_or_create(
        title=title,
        defaults=dict(
            author=author,
            price=price,
            published=date(2020, 1, 1),
            description=f"{title} - sample video, stream it in your browser.",
            is_published=True,
            video_url=f"{BASE}{filename}",
        ),
    )
    if was_created:
        created += 1
        book.cover_image.save("cover.webp", render_book_cover(title, author_name), save=False)
        book.save()
    elif not book.video_url:
        book.video_url = f"{BASE}{filename}"
        book.save()

print(f"Seeded {created} new video books (total books now {Book.objects.count()}).")
