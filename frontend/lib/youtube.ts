// Client-side YouTube URL helpers — mirror store/youtube.py so the player and
// admin previews can recognise links without a round-trip.

// Accepted forms (keep in sync with _VIDEO_ID_RE in store/youtube.py):
//   youtube.com/watch?v=ID (v= may follow other params, e.g. ?feature=share&v=ID),
//   youtu.be/ID, /embed/ID, /shorts/ID, /live/ID
const VIDEO_ID_RE =
  /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/;

export function youtubeId(url?: string | null): string | null {
  if (!url) return null;
  const match = url.match(VIDEO_ID_RE);
  return match ? match[1] : null;
}

export function isYouTube(url?: string | null): boolean {
  return youtubeId(url) !== null;
}

export function youtubeEmbedUrl(url?: string | null): string | null {
  const id = youtubeId(url);
  return id ? `https://www.youtube.com/embed/${id}` : null;
}

export function youtubeThumb(url?: string | null): string | null {
  const id = youtubeId(url);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
}
