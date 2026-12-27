// Mirrors store/previews.py: how long a free audio/video preview plays. The server
// only sends a prefix of the file, and the player stops itself at the same point so
// the clip ends cleanly instead of stalling where the data runs out.

import type { Book, PreviewKind } from "./types";

export const PREVIEW_SECONDS = 30;
const MAX_FRACTION = 0.25;
const MIN_SECONDS = 3;

export function previewSeconds(duration: number | null | undefined): number {
  if (duration == null || duration <= 0) return PREVIEW_SECONDS;
  const s = Math.floor(Math.min(PREVIEW_SECONDS, duration * MAX_FRACTION));
  return s >= MIN_SECONDS ? s : 0;
}

export function hasPreview(b: Pick<Book, "preview_media">, kind: PreviewKind): boolean {
  return Boolean(b.preview_media?.includes(kind));
}

export function previewLimit(b: Pick<Book, "audio_duration" | "video_duration">, kind: PreviewKind): number {
  return previewSeconds(kind === "audio" ? b.audio_duration : b.video_duration);
}

/** "0:07" */
export function clock(total: number): string {
  const s = Math.max(0, Math.floor(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
