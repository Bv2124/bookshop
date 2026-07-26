"""Lightweight YouTube helpers (no API key, no third-party packages).

We never download the video — admins paste a link and we store the URL on the
Book (``video_url``). To make the catalogue look good we fetch the title,
channel name, and thumbnail via YouTube's public oEmbed endpoint, and we
best-effort download the thumbnail to use as the book cover.
"""
import json
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import re

# Matches the 11-char video id in the common YouTube URL shapes:
#   youtube.com/watch?v=ID, youtu.be/ID, /embed/ID, /shorts/ID, /live/ID
_VIDEO_ID_RE = re.compile(
    r"(?:youtube\.com/(?:watch\?v=|embed/|shorts/|live/)|youtu\.be/)"
    r"([A-Za-z0-9_-]{11})"
)

_UA = {"User-Agent": "Mozilla/5.0 (compatible; BookshopBot/1.0)"}


def extract_video_id(url: str):
    """Return the 11-character video id, or None if this isn't a YouTube URL."""
    if not url:
        return None
    match = _VIDEO_ID_RE.search(url)
    return match.group(1) if match else None


def fetch_oembed(url: str, timeout: int = 8) -> dict:
    """Look up a YouTube video's public metadata via oEmbed.

    Returns a dict with video_id/title/author_name/thumbnail_url/embed_url/
    watch_url. Raises ValueError for non-YouTube URLs and propagates network
    errors so the caller can report them per-URL.
    """
    video_id = extract_video_id(url)
    if not video_id:
        raise ValueError("That doesn't look like a YouTube link.")

    watch_url = f"https://www.youtube.com/watch?v={video_id}"
    oembed_url = "https://www.youtube.com/oembed?" + urlencode(
        {"url": watch_url, "format": "json"}
    )
    req = Request(oembed_url, headers=_UA)
    with urlopen(req, timeout=timeout) as resp:  # noqa: S310 (trusted host)
        data = json.loads(resp.read().decode("utf-8"))

    return {
        "video_id": video_id,
        "title": data.get("title", "") or watch_url,
        "author_name": data.get("author_name", "") or "YouTube",
        "thumbnail_url": data.get("thumbnail_url")
        or f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
        "embed_url": f"https://www.youtube.com/embed/{video_id}",
        "watch_url": watch_url,
    }


# Hosts we'll fetch thumbnail bytes from (YouTube-controlled image CDNs). Keeps
# download_bytes from being turned into an SSRF primitive via a crafted URL.
_IMG_HOSTS = ("ytimg.com", "youtube.com", "ggpht.com", "googleusercontent.com")


def download_bytes(url: str, timeout: int = 8, max_bytes: int = 5_000_000) -> bytes:
    """Fetch a remote thumbnail, restricted to YouTube image hosts (SSRF-safe)
    with a size cap. Caller handles failures."""
    from urllib.parse import urlparse

    host = (urlparse(url).hostname or "").lower()
    if not any(host == h or host.endswith("." + h) for h in _IMG_HOSTS):
        raise ValueError("Refusing to fetch from a non-allowlisted host.")
    req = Request(url, headers=_UA)
    with urlopen(req, timeout=timeout) as resp:  # noqa: S310 (allowlisted host)
        return resp.read(max_bytes)
