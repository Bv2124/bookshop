// "Page 12 of 200" / "4:10 of 32:00" copy for one format of an owned book, and
// the library's progress states. Same wording as the book page's format tiles
// (components/media/ContinueFormats.tsx).

import { clock } from "./bookProgress";
import { hasProgress, isInProgress, type Medium } from "./resume";
import type { Book, LibraryEntry, Progress } from "./types";

export function progressDetail(m: Medium, book: Book, p: Progress | null): string {
  if (!hasProgress(m, p)) {
    if (m === "read") return book.page_count ? `${book.page_count} pages` : "Not started";
    const total = m === "listen" ? book.audio_duration : book.video_duration;
    return total ? `${clock(total)} long` : "Not started";
  }
  if (m === "read") return `Page ${p!.last_page}${book.page_count ? ` of ${book.page_count}` : ""}`;
  const pos = m === "listen" ? p!.audio_position : p!.video_position;
  const total = m === "listen" ? book.audio_duration : book.video_duration;
  return total ? `${clock(pos)} of ${clock(total)}` : `At ${clock(pos)}`;
}

export type LibraryStatus = "in_progress" | "not_started" | "finished";

/** Finished at ~100%; in progress once opened or past the start; else not started. */
export function libraryStatus(entry: Pick<LibraryEntry, "progress" | "last_opened_at">): LibraryStatus {
  if ((entry.progress?.percent ?? 0) >= 99) return "finished";
  return isInProgress(entry) ? "in_progress" : "not_started";
}
