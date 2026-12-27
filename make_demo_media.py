"""Replace the seeded books' placeholder files with REAL, valid media so the
in-browser reader and audio player work.

Run:  python manage.py shell -c "exec(open('make_demo_media.py').read())"

- PDFs: multi-page documents generated with Pillow (valid, render in pdf.js).
- Audio: short WAV tones generated with the stdlib (valid, play in <audio>).
"""
import io
import math
import struct
import wave

from django.core.files.base import ContentFile
from PIL import Image, ImageDraw, ImageFont

from store.models import Book

BODY = (
    "This is a demo edition, made so you can try the Vaasi reader before you buy. "
    "Turn the page with the arrows or a swipe, highlight a line you like, and add a "
    "note to come back to later. Switch to the audiobook or the video edition at any "
    "time: your place follows you from one format to the next, on every device."
)


def wrap(draw, text, font, max_w):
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


def make_pdf(title, pages=8):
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
            d.text((60, 70), f"{title}", fill=(150, 150, 150), font=body_font)
        y = 300 if i == 1 else 140
        for _ in range(8):
            for ln in wrap(d, BODY, body_font, 700):
                d.text((60, y), ln, fill=(40, 40, 40), font=body_font)
                y += 38
            y += 20
        d.text((380, 1040), str(i), fill=(120, 120, 120), font=body_font)
        images.append(im)
    buf = io.BytesIO()
    images[0].save(buf, format="PDF", save_all=True, append_images=images[1:])
    return ContentFile(buf.getvalue(), name="book.pdf"), pages


def make_wav(seconds=30, freq=210, framerate=8000):
    buf = io.BytesIO()
    w = wave.open(buf, "wb")
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(framerate)
    frames = bytearray()
    for n in range(int(seconds * framerate)):
        # Gentle tone with a slow tremolo so it's audibly "playing".
        amp = 2500 * (0.6 + 0.4 * math.sin(2 * math.pi * 0.3 * n / framerate))
        val = int(amp * math.sin(2 * math.pi * freq * n / framerate))
        frames += struct.pack("<h", val)
    w.writeframes(bytes(frames))
    w.close()
    return ContentFile(buf.getvalue(), name="book.wav"), seconds


def needs_demo_media(field) -> bool:
    """Only replace a file that is missing or is one of the tiny placeholders the
    seed scripts write (a ~50-byte PDF stub, a ~4 KB silent "MP3"). Real uploads,
    e.g. a publisher's book, must never be overwritten by a deploy."""
    try:
        return field.size < 10_000
    except (FileNotFoundError, OSError, ValueError):
        return True  # the file is gone (ephemeral disk wiped on deploy)


def is_generated_pdf(field) -> bool:
    """True for a PDF this script made earlier (Pillow stamps its header), so its
    text can be refreshed, e.g. the old Lorem ipsum filler. Uploaded PDFs never
    carry this marker."""
    try:
        with field.open("rb") as fh:
            return b"created by Pillow PDF driver" in fh.read(128)
    except (FileNotFoundError, OSError, ValueError):
        return False


pdf_fixed = audio_fixed = 0
for book in Book.objects.all():
    changed = False
    if book.pdf_file and (needs_demo_media(book.pdf_file) or is_generated_pdf(book.pdf_file)):
        content, pages = make_pdf(book.title)
        book.pdf_file.save("book.pdf", content, save=False)
        book.page_count = pages
        pdf_fixed += 1
        changed = True
    if book.audio_file and needs_demo_media(book.audio_file):
        content, secs = make_wav()
        book.audio_file.save("book.wav", content, save=False)
        book.audio_duration = secs
        audio_fixed += 1
        changed = True
    if changed:
        book.save()

print(f"Replaced {pdf_fixed} PDFs and {audio_fixed} audio files with valid media.")
