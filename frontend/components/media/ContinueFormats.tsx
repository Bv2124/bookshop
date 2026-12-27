"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getProgress } from "@/lib/api";
import { clock, formatPercent } from "@/lib/bookProgress";
import { ticketPrefetchProps } from "@/lib/mediaTicket";
import { hasProgress, MEDIA, mediaOf, resumeMedium, type Medium } from "@/lib/resume";
import type { Book, Progress } from "@/lib/types";
import { FORMAT_ICON } from "./FormatSwitcher";

const NAME: Record<Medium, string> = { read: "Read", listen: "Listen", watch: "Watch" };
const KIND = { read: "pdf", listen: "audio", watch: "video" } as const;

function detail(m: Medium, book: Book, p: Progress | null): string {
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

/**
 * The owner's way into a book: one big "continue" button for the format they
 * were last in, and a tile per format showing how far along they are, so the
 * book page reads as "your progress" rather than three equal buttons.
 */
export default function ContinueFormats({ book }: { book: Book }) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    getProgress(book.id)
      .then((p) => !cancelled && setProgress(p))
      .catch(() => {})
      .finally(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [book.id]);

  const media = mediaOf(book);
  if (media.length === 0) {
    return <p className="text-sm text-zinc-500 dark:text-zinc-400">You own this, but no readable files have been uploaded yet.</p>;
  }
  const resume = resumeMedium({ book, progress }) ?? media[0];
  const resuming = hasProgress(resume, progress);
  const prefetch = (m: Medium) => (m === "watch" && book.video_url ? {} : ticketPrefetchProps(book.id, KIND[m]));

  return (
    <div className="anim-fade-up overflow-hidden rounded-2xl border border-zinc-200 bg-gradient-to-br from-indigo-50 via-white to-rose-50 p-4 shadow-sm dark:border-zinc-800 dark:from-indigo-950/40 dark:via-zinc-900 dark:to-rose-950/20 sm:p-5">
      <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600 dark:text-indigo-300">
        {resuming ? "Pick up where you left off" : "Your book is ready"}
      </p>

      <Link
        href={`${MEDIA[resume].href}/${book.id}`}
        {...prefetch(resume)}
        className={`group mt-3 flex items-center gap-3 rounded-xl bg-zinc-900 px-4 py-3 text-white shadow-lg shadow-zinc-900/20 transition hover:-translate-y-0.5 hover:shadow-xl active:translate-y-0 dark:bg-white dark:text-zinc-900 ${loaded ? "" : "opacity-80"}`}
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15 dark:bg-zinc-900/10">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden="true">
            <path d={FORMAT_ICON[resume]} />
          </svg>
        </span>
        <span className="min-w-0">
          <span className="block font-semibold">{resuming ? MEDIA[resume].resume : MEDIA[resume].start}</span>
          <span className="block truncate text-sm opacity-70">{detail(resume, book, progress)}</span>
        </span>
        <span className="ml-auto text-lg transition-transform group-hover:translate-x-1" aria-hidden="true">→</span>
      </Link>

      {media.length > 1 && (
        <div className={`mt-3 grid gap-2 ${media.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
          {media.map((m, i) => {
            const value = formatPercent(m, book, progress) ?? 0;
            return (
              <Link
                key={m}
                href={`${MEDIA[m].href}/${book.id}`}
                {...prefetch(m)}
                className="anim-fade-up group rounded-xl bg-white/80 p-3 ring-1 ring-zinc-200 transition hover:-translate-y-0.5 hover:bg-white hover:shadow-md dark:bg-zinc-800/60 dark:ring-zinc-700 dark:hover:bg-zinc-800"
                style={{ animationDelay: `${100 + i * 70}ms` }}
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  <svg viewBox="0 0 24 24" className="h-4 w-4 text-indigo-600 dark:text-indigo-300" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden="true">
                    <path d={FORMAT_ICON[m]} />
                  </svg>
                  {NAME[m]}
                  <span className="ml-auto text-xs font-medium tabular-nums text-zinc-500 dark:text-zinc-400">{value}%</span>
                </span>
                <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700">
                  <span className="anim-grow-x block h-full rounded-full bg-indigo-500" style={{ width: `${value}%` }} />
                </span>
                <span className="mt-1.5 block truncate text-xs text-zinc-500 dark:text-zinc-400">{detail(m, book, progress)}</span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
