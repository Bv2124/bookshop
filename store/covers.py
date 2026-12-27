"""Book & collection cover generation ("Duskbind") — Pillow only, no deps.

The single source of truth for turning a title (+author) into an attractive,
deterministic cover image. Same title always yields the same cover, on any OS.

Design: a diagonal two-stop jewel-tone gradient (hue derived from a stable hash
of the title), paper-tooth noise to kill banding, a large translucent initial
bleeding off the top, a soft sheen up top, a dark scrim at the bottom, and a
serif title (auto-fit) + small-caps author over a hairline keyline frame. The
title is pure white and the palette is auto-darkened until white clears WCAG AA
(>=4.5:1) against the lightest pixel it can land on — legibility is guaranteed,
not eyeballed.

Public API:
    render_book_cover(title, author="", *, width=1200, fmt="webp", title_font_path=None) -> ContentFile
    render_collection_cover(name, *, width=1200, fmt="webp") -> ContentFile
    render_collection_promo(name, *, width=1600, fmt="webp") -> ContentFile
    fetch_cover(title, author) -> bytes | None    # Open Library (DEV/SEED only)
    real_cover(title) -> ContentFile | None       # bundled cover for this title, if any
    theme_colors(title) -> (c0, c1, accent)
"""
from __future__ import annotations

import colorsys
import hashlib
import io
import math
import os
import random
from urllib.parse import urlencode, urlparse
from urllib.request import Request, urlopen

from django.core.files.base import ContentFile
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

# --- Fonts -----------------------------------------------------------------
# Ordered absolute-path candidates; first existing file wins. Final fallback is
# Pillow's built-in font so generation never hard-fails on a bare server.
_TITLE_FONTS = [
    "C:/Windows/Fonts/georgiab.ttf", "C:/Windows/Fonts/palab.ttf",
    "C:/Windows/Fonts/timesbd.ttf", "C:/Windows/Fonts/constanb.ttf",
    "/System/Library/Fonts/Supplemental/Georgia Bold.ttf",
    "/Library/Fonts/Georgia Bold.ttf",
    "/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSerifBold.ttf",
]
_AUTHOR_FONTS = [
    "C:/Windows/Fonts/georgia.ttf", "C:/Windows/Fonts/pala.ttf",
    "C:/Windows/Fonts/times.ttf", "C:/Windows/Fonts/constan.ttf",
    "/System/Library/Fonts/Supplemental/Georgia.ttf",
    "/System/Library/Fonts/Supplemental/Times New Roman.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSerif.ttf",
]


def load_font(candidates, size):
    for p in candidates:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except OSError:
                continue
    try:
        return ImageFont.load_default(size=size)  # Pillow >=10.1: scalable
    except TypeError:
        return ImageFont.load_default()  # older Pillow: bitmap


def _title_font(size, override=None):
    return load_font(([override] if override else []) + _TITLE_FONTS, size)


def _author_font(size):
    return load_font(_AUTHOR_FONTS, size)


# --- Palette (deterministic + contrast-guaranteed) -------------------------

def _rel_lum(rgb):
    def f(c):
        c /= 255.0
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = map(f, rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _contrast(a, b):
    la, lb = _rel_lum(a), _rel_lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


def _rgb(h, s, v):
    return tuple(round(c * 255) for c in colorsys.hsv_to_rgb(h, s, v))


_WHITE = (255, 255, 255)


def theme_colors(seed_text):
    """Deterministic (c0 top-left, c1 bottom-right, accent) from a stable hash.

    Uses hashlib (NOT builtin hash(), which is per-process salted) so the same
    title renders identically everywhere. White text is guaranteed >=4.5:1
    against c0 — the lightest pixel the title can sit on.
    """
    n = int(hashlib.sha1(seed_text.encode("utf-8")).hexdigest(), 16)
    hue = (n % 360) / 360.0
    v0 = 0.42
    c0 = _rgb(hue, 0.55, v0)
    while _contrast(_WHITE, c0) < 4.5 and v0 > 0.12:
        v0 *= 0.94
        c0 = _rgb(hue, 0.55, v0)
    c1 = _rgb((hue + 0.04) % 1.0, 0.85, 0.16)
    accent = _rgb(hue, 0.18, 0.96)
    return c0, c1, accent


# --- Building blocks -------------------------------------------------------

def _diagonal_gradient(size, c0, c1, angle=35):
    """Smooth two-stop diagonal gradient with no unfilled corners."""
    w, h = size
    d = int(math.ceil(math.hypot(w, h)))
    ramp = Image.new("RGB", (1, d))
    for y in range(d):
        t = y / (d - 1)
        ramp.putpixel((0, y), (
            round(c0[0] + (c1[0] - c0[0]) * t),
            round(c0[1] + (c1[1] - c0[1]) * t),
            round(c0[2] + (c1[2] - c0[2]) * t),
        ))
    grad = ramp.resize((d, d)).rotate(angle, resample=Image.BICUBIC, expand=False)
    left, top = (d - w) // 2, (d - h) // 2
    return grad.crop((left, top, left + w, top + h))


def _paper_tooth(ground, seed_text):
    """Subtle paper-grain to kill gradient banding. Deterministic: the grain is
    seeded from the title (Image.effect_noise is unseeded random, which would
    make otherwise-identical covers differ byte-for-byte)."""
    w, h = ground.size
    tw, th = max(1, w // 4), max(1, h // 4)  # low-res grain, upscaled = softer
    rnd = random.Random(int(hashlib.sha1(("tooth:" + seed_text).encode()).hexdigest(), 16))
    noise = Image.frombytes("L", (tw, th), rnd.randbytes(tw * th)).resize((w, h)).convert("RGB")
    return Image.blend(ground, noise, 0.045)


def _bottom_scrim(size, start_frac=0.46, max_alpha=170):
    """A transparent->dark vertical scrim over the lower area (darkens only)."""
    w, h = size
    col = Image.new("L", (1, h), 0)
    y0 = int(h * start_frac)
    for y in range(y0, h):
        col.putpixel((0, y), int(max_alpha * ((y - y0) / (h - y0)) ** 1.2))
    layer = Image.new("RGBA", (w, h), (8, 8, 12, 0))
    layer.putalpha(col.resize((w, h)))
    return layer


def _sheen(size):
    """A soft white glow in the UPPER area only (never brightens the title)."""
    w, h = size
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(layer).polygon(
        [(-w * 0.15, h * 0.14), (w * 0.55, -h * 0.06),
         (w * 0.72, h * 0.02), (w * 0.06, h * 0.30)],
        fill=(255, 255, 255, 30),
    )
    layer = layer.filter(ImageFilter.GaussianBlur(int(w * 0.06)))
    cut = Image.new("L", (w, h), 255)
    ImageDraw.Draw(cut).rectangle([0, int(h * 0.5), w, h], fill=0)
    layer.putalpha(ImageChops.multiply(layer.split()[3], cut))
    return layer


_ARTICLES = {"the", "a", "an"}


def _watermark_initial(title):
    """First letter for the big watermark, skipping a leading article so e.g.
    'The Midnight Library' -> 'M' (more distinctive than a wall of 'T's)."""
    words = title.split()
    if len(words) > 1 and words[0].casefold() in _ARTICLES:
        words = words[1:]
    for ch in " ".join(words):
        if ch.isalnum():
            return ch.upper()
    return "?"


def _wrap(draw, text, font, max_w):
    words, lines, line = text.split(), [], ""
    for w in words:
        test = (line + " " + w).strip()
        if draw.textlength(test, font=font) <= max_w or not line:
            line = test
        else:
            lines.append(line)
            line = w
    if line:
        lines.append(line)
    return lines


def _fit_title(draw, text, max_w, start, min_size, override=None, max_lines=4):
    size = start
    while size >= min_size:
        f = _title_font(size, override)
        lines = _wrap(draw, text, f, max_w)
        if len(lines) <= max_lines and all(
            draw.textlength(ln, font=f) <= max_w for ln in lines
        ):
            return f, lines, size
        size -= max(2, start // 40)
    f = _title_font(min_size, override)
    return f, _wrap(draw, text, f, max_w)[:max_lines], min_size


def _encode(img, fmt):
    fmt = (fmt or "webp").lower()
    buf = io.BytesIO()
    rgb = img.convert("RGB")
    try:
        if fmt == "webp":
            rgb.save(buf, "WEBP", quality=80, method=6)
            return ContentFile(buf.getvalue(), name="cover.webp")
        if fmt in ("jpeg", "jpg"):
            rgb.save(buf, "JPEG", quality=82, progressive=True, optimize=True)
            return ContentFile(buf.getvalue(), name="cover.jpg")
        rgb.save(buf, "PNG", optimize=True)
        return ContentFile(buf.getvalue(), name="cover.png")
    except Exception:
        buf = io.BytesIO()
        rgb.save(buf, "PNG")
        return ContentFile(buf.getvalue(), name="cover.png")


_SS = 3  # supersample factor for crisp text only


def _compose(title, author, w, h, *, watermark=True, show_title=True, title_font_path=None):
    """Render the full composition at (w, h). Text is drawn supersampled and
    downscaled for crisp glyph edges; soft layers stay at final resolution.

    ``show_title=False`` yields a textless branded background (used for the
    collection brochure banner, whose title is overlaid as HTML by the frontend
    — baking it in would duplicate it)."""
    c0, c1, accent = theme_colors(title)
    ground = _diagonal_gradient((w, h), c0, c1)
    ground = _paper_tooth(ground, title).convert("RGBA")

    if watermark:
        wm = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        ImageDraw.Draw(wm).text(
            (w * 0.60, -h * 0.05), _watermark_initial(title),
            font=_title_font(int(h * 0.62), title_font_path),
            fill=(255, 255, 255, 22), anchor="ma",
        )
        ground = Image.alpha_composite(ground, wm)

    try:
        ground = Image.alpha_composite(ground, _sheen((w, h)))
    except Exception:
        pass
    ground = Image.alpha_composite(ground, _bottom_scrim((w, h)))

    if show_title:
        # Text layer, supersampled for crisp glyph edges.
        tw, th = w * _SS, h * _SS
        tl = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
        td = ImageDraw.Draw(tl)
        margin = int(w * 0.085) * _SS
        tf, lines, tsize = _fit_title(
            td, title, tw - 2 * margin,
            start=int(w * 0.135) * _SS, min_size=int(w * 0.055) * _SS,
            override=title_font_path,
        )
        line_h = int(tsize * 1.12)
        y = int(th * 0.82) - line_h * len(lines)
        for ln in lines:
            td.text((tw // 2, y), ln, font=tf, fill=(255, 255, 255, 255), anchor="ma")
            y += line_h
        if author:
            rule_y = y + int(th * 0.018)
            td.line([(tw // 2 - 74 * _SS, rule_y), (tw // 2 + 74 * _SS, rule_y)],
                    fill=accent + (230,), width=3 * _SS)
            td.text((tw // 2, rule_y + int(th * 0.020)), author.upper(),
                    font=_author_font(int(w * 0.048) * _SS), fill=accent + (255,), anchor="ma")
        out = Image.alpha_composite(ground, tl.resize((w, h), Image.LANCZOS))
    else:
        out = ground

    # Hairline keyline frame.
    frame = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    inset = int(w * 0.026)
    ImageDraw.Draw(frame).rectangle(
        [inset, inset, w - inset - 1, h - inset - 1],
        outline=(255, 255, 255, 70), width=max(2, w // 380),
    )
    return Image.alpha_composite(out, frame)


# --- Public renderers ------------------------------------------------------

def render_book_cover(title, author="", *, width=1200, fmt="webp", title_font_path=None):
    """A 3:4 book cover — matches the frontend's aspect-[3/4] card exactly."""
    h = width * 4 // 3
    return _encode(_compose(title, author, width, h, title_font_path=title_font_path), fmt)


def render_collection_cover(name, *, width=1200, fmt="webp"):
    """A 3:4 collection cover (same system, no author line)."""
    h = width * 4 // 3
    return _encode(_compose(name, "", width, h), fmt)


def render_collection_promo(name, *, width=1600, fmt="webp"):
    """A 16:9 brochure banner — textless, since the home carousel overlays the
    collection title/tagline/CTA as HTML on top of it."""
    h = width * 9 // 16
    return _encode(_compose(name, "", width, h, watermark=True, show_title=False), fmt)


# --- Bundled real covers ----------------------------------------------------
# Shipped in store/real_covers/ (sources and licences in SOURCES.md there), keyed
# by exact book title: the published covers of the real works in the showcase
# catalogue, and for the invented demo titles a public-domain painting or
# illustration that fits the book, with its title and author set on it. Any
# other book keeps its generated cover.

REAL_COVERS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "real_covers")
REAL_COVER_FILES = {
    "Alice's Adventures in Wonderland": "alice.webp",
    "Pride and Prejudice": "pride.webp",
    "Frankenstein": "frank.webp",
    "Dracula": "dracula.webp",
    "The Great Gatsby": "gatsby.webp",
    "Think Python": "thinkpython.webp",
    "Think Java": "thinkjava.webp",
    "Think Stats": "thinkstats.webp",
    "Eloquent JavaScript": "eloquent.webp",
    "Sintel (Trailer)": "sintel.webp",
    "Big Buck Bunny (Full Film)": "bunny.webp",
    # Three items of one film: a different official poster each, so shelves vary.
    "Big Buck Bunny (YouTube Edition)": "bunny-poster2.webp",
    "Big Buck Bunny: Ten-Second Teaser": "bunny-rodents.webp",
    # Invented demo titles (seed_learning_demo.py): fitting public-domain art.
    "Python in an Afternoon": "book-python.webp",
    "How the Internet Works": "book-internet.webp",
    "Money Basics": "book-money.webp",
    "Brains and Learning": "book-brain.webp",
    "The Last Train to Halden": "book-train.webp",
    "Silent Frequency": "book-silent.webp",
    "The Lighthouse Ledger": "book-lighthouse.webp",
    "Pip the Penguin Learns to Share": "book-penguin.webp",
    "The Little Cloud's Big Journey": "book-cloud.webp",
    "Zara and the Number Garden": "book-garden.webp",
    "Small Steps, Big Habits": "book-habits.webp",
    "Calm Mind, Clear Day": "book-calm.webp",
    "Speak with Confidence": "book-speak.webp",
    "Study Smarter: 10 Quick Tips": "book-study.webp",
    "A Bedtime Story Sampler": "book-bedtime.webp",
}


def real_cover_bytes(title) -> bytes | None:
    """The bundled published cover for this exact title, or None."""
    filename = REAL_COVER_FILES.get((title or "").strip())
    if not filename:
        return None
    try:
        with open(os.path.join(REAL_COVERS_DIR, filename), "rb") as fh:
            return fh.read()
    except OSError:
        return None


# Collections whose images are made from famous public-domain pictures:
# (3:4 cover, 21:9 home-page banner). Sources in real_covers/SOURCES.md.
REAL_COLLECTION_FILES = {
    "Gothic and Wonder Classics": ("collection-gothic.webp", "collection-gothic-banner.webp"),
    # Collections of invented demo titles get a famous painting that fits the theme.
    "Education": ("collection-education.webp", "collection-education-banner.webp"),
    "Personal Growth": ("collection-growth.webp", "collection-growth-banner.webp"),
    "Thriller": ("collection-thriller.webp", "collection-thriller-banner.webp"),
    "Children's Corner": ("collection-children.webp", "collection-children-banner.webp"),
    "Free Starter Shelf": ("collection-starter.webp", "collection-starter-banner.webp"),
}


def real_collection_bytes(title, kind="cover") -> bytes | None:
    """The bundled image for a collection: kind "cover" (3:4) or "promo" (banner)."""
    files = REAL_COLLECTION_FILES.get((title or "").strip())
    if not files:
        return None
    try:
        with open(os.path.join(REAL_COVERS_DIR, files[0 if kind == "cover" else 1]), "rb") as fh:
            return fh.read()
    except OSError:
        return None


def real_cover(title) -> ContentFile | None:
    """real_cover_bytes() wrapped as a ContentFile ready for an ImageField."""
    data = real_cover_bytes(title)
    return ContentFile(data, name="cover.webp") if data else None


def ensure_cover(book) -> bool:
    """Give a book with no cover image its fallback one, right away.

    Used when a book is added without an uploaded cover: the bundled published
    cover if the title has one, otherwise the generated cover. Best-effort — a
    failure is logged and the book simply stays without a cover (the storefront
    shows its placeholder and the next deploy's seed_covers fills it in).
    Returns True when a cover was added.
    """
    if book.cover_image:
        return False
    try:
        real = real_cover_bytes(book.title)
        if real is not None:
            name, content = f"real-cover_{book.pk}.webp", ContentFile(real)
        else:
            author = getattr(book.author, "name", "") if book.author_id else ""
            name, content = f"cover_{book.pk}.webp", render_book_cover(book.title, author)
        book.cover_image.save(name, content, save=True)  # Book.save builds the thumbnail
        return True
    except Exception:  # noqa: BLE001 - never block adding a book over its cover
        import logging
        logging.getLogger("store").warning("Could not add a fallback cover for book %s",
                                           book.pk, exc_info=True)
        return False


# --- Optional online fetch (DEV/SEED convenience; unlicensed art) -----------
# LICENSING: neither Open Library nor Google Books licenses cover ARTWORK —
# publisher copyright remains. Google Books is avoided (forced branding + ToS
# barring paid use). Open Library is lower-risk (metadata CC0, no branding) and
# used ONLY behind `--online` for demo/seed data. Production covers must be the
# generated ones (fully owned, the default) or publisher/aggregator-licensed.
_ALLOWED_HOST_SUFFIXES = ("openlibrary.org", "archive.org")
_UA = {"User-Agent": "BookshopBot/1.0 (cover seeder)"}


def _host_ok(url):
    host = (urlparse(url).hostname or "").lower()
    return any(host == s or host.endswith("." + s) for s in _ALLOWED_HOST_SUFFIXES)


def _norm(s):
    return "".join(c for c in (s or "").casefold() if c.isalnum() or c.isspace()).strip()


def fetch_cover(title, author, *, timeout=6, max_bytes=3_000_000):
    """Best-effort real cover from Open Library, or None (offline / no match).
    Never raises — the caller falls back to the generated cover."""
    try:
        q = urlencode({
            "title": title, "author": author, "limit": 1,
            "fields": "title,author_name,cover_i",
        })
        search = f"https://openlibrary.org/search.json?{q}"
        if not _host_ok(search):
            return None
        import json
        req = Request(search, headers=_UA)
        with urlopen(req, timeout=timeout) as resp:  # noqa: S310 (allowlisted host)
            data = json.loads(resp.read(max_bytes + 1).decode("utf-8", "replace"))
        docs = data.get("docs") or []
        if not docs:
            return None
        doc = docs[0]
        cover_i = doc.get("cover_i")
        if not cover_i:
            return None
        # Loose title match to avoid pulling the wrong edition's art.
        nt, dt = _norm(title), _norm(doc.get("title", ""))
        if nt and dt and nt not in dt and dt not in nt:
            return None
        img_url = f"https://covers.openlibrary.org/b/id/{int(cover_i)}-L.jpg?default=false"
        if not _host_ok(img_url):
            return None
        req = Request(img_url, headers=_UA)
        with urlopen(req, timeout=timeout) as resp:  # noqa: S310
            ctype = resp.headers.get("Content-Type", "")
            if not ctype.startswith("image/"):
                return None
            data = resp.read(max_bytes + 1)
            if len(data) > max_bytes or len(data) < 1000:
                return None
            return data
    except Exception:
        return None
