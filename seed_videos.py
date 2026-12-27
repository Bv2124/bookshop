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

# The Blender open-movie films are real short films and stay on the storefront.
# Google's "For Bigger ..." ad clips and car test reels read as test data on the
# live site, so they are seeded unpublished (and older published rows are hidden).
STOREFRONT = {"BigBuckBunny.mp4", "ElephantsDream.mp4", "Sintel.mp4", "TearsOfSteel.mp4"}

DESCRIPTIONS = {
    "Big Buck Bunny": "A gentle giant of a rabbit gets his own back on three bullying rodents. The Blender Institute's much-loved open movie.",
    "Elephants Dream": "Two men explore a strange, endless machine. The world's first open movie, made with free software by the Blender Foundation.",
    "Sintel": "A young woman searches a harsh land for the baby dragon she once rescued. A moving fantasy short from the Blender Foundation.",
    "Tears Of Steel": "In a future Amsterdam, scientists try to save the world from robots by restaging a breakup. Live action meets visual effects.",
}
TEMPLATE_SUFFIX = " - sample video, stream it in your browser."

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
            description=DESCRIPTIONS.get(title, f"{title} - sample video, stream it in your browser."),
            is_published=filename in STOREFRONT,
            video_url=f"{BASE}{filename}",
        ),
    )
    if was_created:
        created += 1
        book.cover_image.save("cover.webp", render_book_cover(title, author_name), save=False)
        book.save()
    else:
        fields = []
        if not book.video_url:
            book.video_url = f"{BASE}{filename}"
            fields.append("video_url")
        if filename not in STOREFRONT and book.is_published:
            book.is_published = False
            fields.append("is_published")
        if title in DESCRIPTIONS and book.description == f"{title}{TEMPLATE_SUFFIX}":
            book.description = DESCRIPTIONS[title]
            fields.append("description")
        if fields:
            book.save(update_fields=fields)

print(f"Seeded {created} new video books (total books now {Book.objects.count()}).")
