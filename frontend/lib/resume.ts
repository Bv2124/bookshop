// Which reader a library entry should open, and how to word the button. Shared by
// the library page and the home "Continue" row.

import type { Book, LibraryEntry, Progress } from "./types";

export type Medium = "read" | "listen" | "watch";

export const MEDIA: Record<
  Medium,
  { href: string; icon: string; start: string; resume: string; kind: "pdf" | "audio" | "video" }
> = {
  read: { href: "/read", icon: "📖", start: "Start reading", resume: "Continue reading", kind: "pdf" },
  listen: { href: "/listen", icon: "🎧", start: "Start listening", resume: "Continue listening", kind: "audio" },
  watch: { href: "/watch", icon: "🎬", start: "Start watching", resume: "Continue watching", kind: "video" },
};

/** The book's media in display order. */
export function mediaOf(book: Pick<Book, "has_pdf" | "has_audio" | "has_video">): Medium[] {
  return [book.has_pdf && "read", book.has_audio && "listen", book.has_video && "watch"].filter(
    Boolean
  ) as Medium[];
}

/**
 * Whether the reader has got past the start of this medium. Progress rows default to
 * last_page 1 and zero positions, so only values past those defaults count — an
 * audiobook must not say "Continue reading".
 */
export function hasProgress(m: Medium, progress: Progress | null | undefined): boolean {
  if (!progress) return false;
  if (m === "read") return progress.last_page > 1;
  if (m === "listen") return progress.audio_position > 0;
  return progress.video_position > 0;
}

/**
 * The medium to resume: the one the reader used last (when the book still has it),
 * else one with progress, else the first; null when nothing is readable.
 */
export function resumeMedium(entry: Pick<LibraryEntry, "book" | "progress">): Medium | null {
  const media = mediaOf(entry.book);
  const last = entry.progress?.last_medium;
  if (last && media.includes(last)) return last;
  return media.find((m) => hasProgress(m, entry.progress)) ?? media[0] ?? null;
}

/** An entry belongs in "Continue" once it was opened or has any progress. */
export function isInProgress(entry: Pick<LibraryEntry, "progress" | "last_opened_at">): boolean {
  return Boolean(entry.last_opened_at) || (entry.progress?.percent ?? 0) > 0;
}

/** Streak chip copy, or "" at zero (the chip is hidden). */
export function streakLabel(current: number | null | undefined): string {
  const n = current ?? 0;
  return n > 0 ? `${n}-day streak` : "";
}
