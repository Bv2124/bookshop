// Chapter helpers shared by the players: which chapter a position falls in, and
// read-along (map an audiobook time to a PDF page and back) using chapters that
// are located in both formats as anchors.

import type { BookChapter } from "./types";

export type ChapterKey = "page" | "audio_start" | "video_start";

export type LocatedChapter = BookChapter & { start: number; index: number };

/** The book's chapters that exist in one format, in order, with their start. */
export function chaptersIn(chapters: BookChapter[] | undefined, key: ChapterKey): LocatedChapter[] {
  return (chapters ?? [])
    .filter((c) => c[key] !== null && c[key] !== undefined)
    .map((c) => ({ ...c, start: c[key] as number }))
    .sort((a, b) => a.start - b.start || a.position - b.position)
    .map((c, index) => ({ ...c, index }));
}

/** Index (in ``located``) of the chapter containing ``value``, or -1 before the first. */
export function chapterIndexAt(located: LocatedChapter[], value: number): number {
  let found = -1;
  for (let i = 0; i < located.length; i++) {
    if (located[i].start <= value + 1e-6) found = i;
    else break;
  }
  return found;
}

/** Where the chapter after ``index`` starts (or ``end`` for the last one). */
export function chapterEnd(located: LocatedChapter[], index: number, end: number): number {
  return located[index + 1]?.start ?? end;
}

/** [seconds, page] anchor points for read-along, oldest first and strictly
 *  increasing in both: the start (0 s, page 1), every chapter that has both an
 *  audio start and a page, and the end (duration, last page). */
export function syncAnchors(
  chapters: BookChapter[] | undefined,
  duration: number,
  numPages: number
): [number, number][] {
  const raw: [number, number][] = [[0, 1]];
  for (const c of chapters ?? []) {
    if (c.audio_start != null && c.page != null) raw.push([c.audio_start, c.page]);
  }
  raw.sort((a, b) => a[0] - b[0]);
  if (duration > 0 && numPages > 0) raw.push([duration, numPages]);
  const out: [number, number][] = [];
  for (const point of raw) {
    const last = out[out.length - 1];
    if (!last || (point[0] > last[0] && point[1] >= last[1])) out.push(point);
  }
  return out;
}

/** The PDF page being narrated at ``seconds`` (linear between anchors). */
export function pageAtTime(seconds: number, anchors: [number, number][]): number {
  if (anchors.length === 0) return 1;
  if (seconds <= anchors[0][0]) return anchors[0][1];
  for (let i = 1; i < anchors.length; i++) {
    const [t0, p0] = anchors[i - 1];
    const [t1, p1] = anchors[i];
    if (seconds < t1) return Math.max(1, Math.floor(p0 + ((seconds - t0) / (t1 - t0)) * (p1 - p0)));
  }
  return anchors[anchors.length - 1][1];
}

/** Where in the audiobook ``page`` begins (the inverse of pageAtTime). */
export function timeAtPage(page: number, anchors: [number, number][]): number {
  if (anchors.length === 0) return 0;
  if (page <= anchors[0][1]) return anchors[0][0];
  for (let i = 1; i < anchors.length; i++) {
    const [t0, p0] = anchors[i - 1];
    const [t1, p1] = anchors[i];
    if (page < p1 || (page === p1 && i === anchors.length - 1)) {
      if (p1 === p0) return t0;
      return t0 + ((page - p0) / (p1 - p0)) * (t1 - t0);
    }
  }
  return anchors[anchors.length - 1][0];
}

/**
 * A time typed into the chapters editor: "75", "1:15" or "1:01:15" (seconds,
 * m:ss, h:mm:ss). "" is null (not in this format); anything else unreadable is
 * NaN so the form can flag it.
 */
export function parseClock(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  if (!/^\d+(\.\d+)?$|^\d+:[0-5]?\d(\.\d+)?$|^\d+:[0-5]?\d:[0-5]?\d(\.\d+)?$/.test(t)) return NaN;
  return t.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

/** The editor's text for a stored time (seconds): m:ss or h:mm:ss, "" for none. */
export function formatClock(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "";
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
