// Per-format progress for one book, shared by the format switcher, the book page's
// "pick up where you left off" card and the players. The API keeps one `percent`
// for the whole book (whichever format saved last), so each format's own share is
// worked out here from its position and the book's length in that format.

import type { Book, Progress } from "./types";
import type { Medium } from "./resume";

type Lengths = Pick<Book, "page_count" | "audio_duration" | "video_duration">;

const pct = (part: number, whole: number) => Math.max(0, Math.min(100, Math.round((part / whole) * 100)));

/** 0–100 for a format, or null when the book's length in it is unknown. */
export function formatPercent(m: Medium, book: Lengths, progress: Progress | null | undefined): number | null {
  if (m === "read") {
    if (!book.page_count || book.page_count <= 0) return null;
    const page = progress?.last_page ?? 1;
    // Page 1 is where everyone starts: it counts as not started yet.
    return page <= 1 ? 0 : pct(page, book.page_count);
  }
  const total = m === "listen" ? book.audio_duration : book.video_duration;
  if (!total || total <= 0) return null;
  const pos = (m === "listen" ? progress?.audio_position : progress?.video_position) ?? 0;
  return pct(pos, total);
}

/** "12:05" / "1:02:09" for a player clock. */
export function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** "About 25 min left" style copy for a number of seconds still to go. */
export function timeLeftLabel(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "Less than a minute left";
  if (minutes < 60) return `${minutes} min left`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h left` : `${h} h ${m} min left`;
}

/**
 * Typical seconds per page from the gaps between page turns this session, or null
 * until there are enough. Gaps under 3 s (flicking through) or over 10 min (the
 * reader walked away) say nothing about reading pace and are dropped; the median
 * keeps one long pause from skewing it.
 */
export function readingPace(gapsSeconds: number[]): number | null {
  const usable = gapsSeconds.filter((g) => g >= 3 && g <= 600).sort((a, b) => a - b);
  if (usable.length < 3) return null;
  const mid = Math.floor(usable.length / 2);
  return usable.length % 2 ? usable[mid] : (usable[mid - 1] + usable[mid]) / 2;
}
