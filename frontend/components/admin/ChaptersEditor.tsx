"use client";

import { formatClock, parseClock } from "@/lib/chapters";
import type { BookChapter } from "@/lib/types";
import { input, label } from "@/components/ui";

/** One editable row: times are kept as typed until the form is saved. */
export interface ChapterRow {
  key: number;
  title: string;
  page: string;
  audio: string;
  video: string;
}

let nextKey = 1;

export function rowsFromChapters(chapters: BookChapter[] | undefined): ChapterRow[] {
  return (chapters ?? []).map((c) => ({
    key: nextKey++,
    title: c.title,
    page: c.page?.toString() ?? "",
    audio: formatClock(c.audio_start),
    video: formatClock(c.video_start),
  }));
}

/** The API payload for the rows, or an error message for the first bad row. */
export function chaptersPayload(rows: ChapterRow[]): { chapters: object[] } | { error: string } {
  const chapters: object[] = [];
  for (const [i, r] of rows.entries()) {
    const n = i + 1;
    if (!r.title.trim()) return { error: `Chapter ${n} needs a title.` };
    const page = r.page.trim() ? Number(r.page) : null;
    if (page !== null && (!Number.isInteger(page) || page < 1)) return { error: `Chapter ${n}: the page must be a whole number from 1.` };
    const audio = parseClock(r.audio);
    const video = parseClock(r.video);
    if (Number.isNaN(audio)) return { error: `Chapter ${n}: write the audio start as 75, 1:15 or 1:01:15.` };
    if (Number.isNaN(video)) return { error: `Chapter ${n}: write the video start as 75, 1:15 or 1:01:15.` };
    chapters.push({ title: r.title.trim(), page, audio_start: audio, video_start: video });
  }
  return { chapters };
}

/**
 * Where each chapter starts in each format: the PDF page, and the time in the
 * audiobook and in the video. Leave a format blank when the chapter isn't in it.
 * Players use this for chapter lists, end-of-chapter sleep and practice
 * questions; read-along uses chapters that have both a page and an audio time.
 */
export default function ChaptersEditor({
  rows,
  onChange,
  error,
}: {
  rows: ChapterRow[];
  onChange: (rows: ChapterRow[]) => void;
  error?: React.ReactNode;
}) {
  function update(key: number, patch: Partial<ChapterRow>) {
    onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }
  function move(index: number, by: -1 | 1) {
    const next = [...rows];
    const [row] = next.splice(index, 1);
    next.splice(index + by, 0, row);
    onChange(next);
  }
  function add() {
    onChange([...rows, { key: nextKey++, title: "", page: "", audio: "", video: "" }]);
  }

  const cell = `${input} !px-2 !py-1.5 text-sm`;
  const badTime = (t: string) => Number.isNaN(parseClock(t));

  return (
    <div className="space-y-2">
      {rows.length > 0 && (
        <div className="hidden grid-cols-[1.5rem_1fr_5rem_6rem_6rem_6.5rem] gap-2 px-1 text-xs font-medium text-zinc-500 sm:grid dark:text-zinc-400">
          <span>#</span>
          <span>Title</span>
          <span>PDF page</span>
          <span>Audio start</span>
          <span>Video start</span>
          <span />
        </div>
      )}
      {rows.map((r, i) => (
        <div key={r.key} className="grid grid-cols-[1.5rem_1fr] items-center gap-2 rounded-lg bg-zinc-50 p-2 sm:grid-cols-[1.5rem_1fr_5rem_6rem_6rem_6.5rem] sm:bg-transparent sm:p-0 dark:bg-zinc-900 sm:dark:bg-transparent">
          <span className="text-xs tabular-nums text-zinc-400">{i + 1}</span>
          <input className={cell} value={r.title} placeholder="Chapter title" aria-label={`Chapter ${i + 1} title`} onChange={(e) => update(r.key, { title: e.target.value })} />
          <input className={`${cell} max-sm:col-start-2`} value={r.page} inputMode="numeric" placeholder="page" aria-label={`Chapter ${i + 1} PDF page`} onChange={(e) => update(r.key, { page: e.target.value })} />
          <input
            className={`${cell} max-sm:col-start-2 ${badTime(r.audio) ? "!border-red-500" : ""}`}
            value={r.audio}
            placeholder="m:ss"
            aria-label={`Chapter ${i + 1} audio start`}
            aria-invalid={badTime(r.audio)}
            onChange={(e) => update(r.key, { audio: e.target.value })}
          />
          <input
            className={`${cell} max-sm:col-start-2 ${badTime(r.video) ? "!border-red-500" : ""}`}
            value={r.video}
            placeholder="m:ss"
            aria-label={`Chapter ${i + 1} video start`}
            aria-invalid={badTime(r.video)}
            onChange={(e) => update(r.key, { video: e.target.value })}
          />
          <div className="flex gap-0.5 max-sm:col-start-2">
            <IconButton label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</IconButton>
            <IconButton label="Move down" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>↓</IconButton>
            <IconButton label="Remove" onClick={() => onChange(rows.filter((x) => x.key !== r.key))}>✕</IconButton>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={add} className="min-h-11 rounded-md border border-dashed border-zinc-300 px-3 py-1.5 sm:min-h-9 text-sm text-zinc-700 transition hover:border-zinc-500 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900">
          + Add chapter
        </button>
        <span className={`${label} !mb-0 font-normal text-zinc-500`}>Times as 75, 1:15 or 1:01:15. Leave a format blank if the chapter isn&apos;t in it.</span>
      </div>
      {error}
    </div>
  );
}

function IconButton({ children, label: text, onClick, disabled }: { children: React.ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={text}
      title={text}
      className="inline-flex h-11 w-11 items-center justify-center rounded-md text-sm sm:h-8 sm:w-8 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-30 dark:hover:bg-zinc-800 dark:hover:text-white"
    >
      {children}
    </button>
  );
}
