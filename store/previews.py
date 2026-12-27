"""Free 30-second previews of a book's audio and video, for anyone.

Like the PDF sample (samples.py) the preview is a *prefix* of the real file, never
the whole thing:

* Audio: MP3 only. An MP3 is a run of independent frames, so its first N bytes are
  a valid, shorter MP3 and every browser plays it as such.
* Video: MP4 only, and only "fast-start" files whose ``moov`` index comes before
  the ``mdat`` media data. Browsers play such a prefix until the data runs out;
  a file with the index at the end is unplayable without the whole file, so it
  simply gets no preview.

How much is given away: ``PREVIEW_SECONDS`` of playback, but never more than
``MAX_FRACTION`` of the title (so a 40-second trailer doesn't go out whole), and
never more than ``MAX_BYTES``. The byte count is estimated from the duration
(constant bit-rate assumption) with a small margin; the player stops itself at
``preview_seconds()`` too, so a generous estimate costs nothing.
"""
from __future__ import annotations

import logging
import math
import struct

from django.core.cache import cache

logger = logging.getLogger("store")

PREVIEW_SECONDS = 30
MAX_FRACTION = 0.25
# Below this many seconds of preview there is nothing worth playing.
MIN_SECONDS = 3
MAX_BYTES = 6 * 1024 * 1024
# Bit-rate is never perfectly even; a little extra stops the clip ending early.
MARGIN = 1.15
# When the duration is unknown assume a 128 kbit/s MP3.
FALLBACK_BYTES_PER_SECOND = 16_000

CACHE_SECONDS = 24 * 3600
MAX_CACHED_BYTES = 2 * 1024 * 1024
# How many top-level MP4 boxes to look through for moov/mdat.
MAX_BOXES = 64

AUDIO_TYPES = {".mp3": "audio/mpeg"}
VIDEO_TYPES = {".mp4": "video/mp4", ".m4v": "video/mp4"}

KINDS = ("audio", "video")


def preview_seconds(duration: int | float | None) -> int:
    """Seconds of playback a preview allows (0 = none). Mirrored by the frontend
    (lib/previews.ts) so the player stops at the same point."""
    if duration is None or duration <= 0:
        return PREVIEW_SECONDS
    seconds = int(min(PREVIEW_SECONDS, duration * MAX_FRACTION))
    return seconds if seconds >= MIN_SECONDS else 0


def prefix_length(size: int, duration, seconds: int, head: int = 0) -> int:
    """Bytes to send for ``seconds`` of a ``size``-byte file lasting ``duration``
    seconds, of which the first ``head`` bytes are headers (the MP4 index)."""
    if size <= 0 or seconds <= 0:
        return 0
    body = max(0, size - head)
    if duration and duration > 0:
        wanted = head + math.ceil(body * (seconds / float(duration)) * MARGIN)
    else:
        wanted = head + seconds * FALLBACK_BYTES_PER_SECOND
    # Never the whole file, whatever the estimate says.
    ceiling = head + int(body * min(1.0, MAX_FRACTION * MARGIN))
    return max(0, min(wanted, ceiling, MAX_BYTES, size - 1))


def _ext(name: str) -> str:
    dot = name.rfind(".")
    return name[dot:].lower() if dot >= 0 else ""


def mp4_media_offset(fh) -> int | None:
    """Offset of the ``mdat`` payload when ``moov`` comes first, else None.

    Walks the top-level boxes of the open (seekable) file ``fh`` reading only each
    box header, so a large ``moov`` index costs nothing extra."""
    pos, seen_moov = 0, False
    for _ in range(MAX_BOXES):
        fh.seek(pos)
        header_bytes = fh.read(16)
        if len(header_bytes) < 8:
            return None
        size, kind = struct.unpack(">I4s", header_bytes[:8])
        header = 8
        if size == 1:
            if len(header_bytes) < 16:
                return None
            size = struct.unpack(">Q", header_bytes[8:16])[0]
            header = 16
        if kind == b"moov":
            seen_moov = True
        elif kind == b"mdat":
            return pos + header if seen_moov else None
        if size < header:  # size 0 ("to end of file") or corrupt
            return None
        pos += size
    return None


def _video_head(book) -> int | None:
    """``mp4_media_offset`` for the book's video file, cached per stored file."""
    field = book.video_file
    key = f"preview:mp4head:v2:{field.name}"
    cached = cache.get(key)
    if cached is not None:
        return cached if cached >= 0 else None
    try:
        with field.storage.open(field.name, "rb") as fh:
            offset = mp4_media_offset(fh)
    except Exception:  # noqa: BLE001 - a missing/unreadable file is just "no preview"
        logger.warning("Could not probe video for preview: book %s", book.pk, exc_info=True)
        return None
    cache.set(key, offset if offset is not None else -1, CACHE_SECONDS)
    return offset


def _source(book, kind):
    """(field, content_type, duration) for a previewable medium, else None."""
    if kind == "audio":
        field, duration, types = book.audio_file, book.audio_duration, AUDIO_TYPES
    elif kind == "video":
        field, duration, types = book.video_file, book.video_duration, VIDEO_TYPES
    else:
        return None
    if not field or _ext(field.name) not in types:
        return None
    if preview_seconds(duration) <= 0:
        return None
    return field, types[_ext(field.name)], duration


def available(book) -> list[str]:
    """Which media of ``book`` have a free preview (for the list serializer)."""
    kinds = []
    if _source(book, "audio"):
        kinds.append("audio")
    if _source(book, "video") and _video_head(book) is not None:
        kinds.append("video")
    return kinds


def build_preview(book, kind: str) -> tuple[bytes, str] | None:
    """(bytes, content type) of the preview, or None when there is none."""
    src = _source(book, kind)
    if src is None:
        return None
    field, content_type, duration = src
    head = 0
    if kind == "video":
        head = _video_head(book)
        if head is None:
            return None
    key = f"preview:v1:{kind}:{book.pk}:{field.name}:{duration}"
    cached = cache.get(key)
    if cached is not None:
        return (cached, content_type) if cached else None
    try:
        length = prefix_length(field.size, duration, preview_seconds(duration), head)
        if length <= head:
            return None
        with field.storage.open(field.name, "rb") as fh:
            data = fh.read(length)
    except Exception:  # noqa: BLE001
        logger.warning("Could not build %s preview: book %s", kind, book.pk, exc_info=True)
        return None
    if len(data) <= MAX_CACHED_BYTES:
        cache.set(key, data, CACHE_SECONDS)
    return data, content_type
