"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getProgress } from "@/lib/api";
import { track } from "@/lib/analytics";
import { formatPercent } from "@/lib/bookProgress";
import { ticketPrefetchProps } from "@/lib/mediaTicket";
import { mediaOf, type Medium } from "@/lib/resume";
import type { Book, Progress } from "@/lib/types";

const LABEL: Record<Medium, string> = { read: "Read", listen: "Listen", watch: "Watch" };
const HREF: Record<Medium, string> = { read: "/read", listen: "/listen", watch: "/watch" };
const KIND = { read: "pdf", listen: "audio", watch: "video" } as const;

export const FORMAT_ICON: Record<Medium, string> = {
  read: "M4 5a2 2 0 012-2h5v18H6a2 2 0 01-2-2zM13 3h5a2 2 0 012 2v14a2 2 0 01-2 2h-5z",
  listen: "M4 15v-3a8 8 0 0116 0v3M4 15a2 2 0 012-2h1v7H6a2 2 0 01-2-2zM20 15a2 2 0 00-2-2h-1v7h1a2 2 0 002-2z",
  watch: "M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM10 9l5 3-5 3z",
};

/** Small progress ring with the format icon inside. */
function Ring({ value, medium, active }: { value: number | null; medium: Medium; active: boolean }) {
  const r = 13;
  const c = 2 * Math.PI * r;
  const v = value ?? 0;
  return (
    <span className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center">
      <svg viewBox="0 0 32 32" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="16" cy="16" r={r} fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth={2.5} />
        {v > 0 && (
          <circle
            cx="16"
            cy="16"
            r={r}
            fill="none"
            stroke={active ? "#818cf8" : "currentColor"}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - v / 100)}
            className="transition-[stroke-dashoffset] duration-700 ease-out"
          />
        )}
      </svg>
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden="true">
        <path d={FORMAT_ICON[medium]} />
      </svg>
    </span>
  );
}

/**
 * Read · Listen · Watch tabs for one book, each with how far the reader is in that
 * format, so moving between formats is one tap instead of a trip back to the book
 * page. Renders nothing for a single-format book.
 */
export default function FormatSwitcher({
  book,
  current,
  live,
  tone = "light",
  compact = false,
}: {
  book: Book;
  current: Medium;
  /** The current format's percent, kept live by the player. */
  live?: number | null;
  tone?: "light" | "dark";
  /** Icons only (labels stay for screen readers). */
  compact?: boolean;
}) {
  const [progress, setProgress] = useState<Progress | null>(null);
  // Fetched on every mount (not cached): the other formats' positions change
  // whenever the reader switches, and a stale ring would look broken.
  useEffect(() => {
    let cancelled = false;
    getProgress(book.id)
      .then((p) => !cancelled && setProgress(p))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [book.id]);

  const media = mediaOf(book);
  if (media.length < 2) return null;

  const dark = tone === "dark";
  return (
    <nav
      aria-label="Switch format"
      className={`inline-flex items-center gap-0.5 rounded-full p-1 ${dark ? "bg-white/10 ring-1 ring-white/10 backdrop-blur" : "bg-zinc-100 dark:bg-zinc-800"}`}
    >
      {media.map((m) => {
        const active = m === current;
        const value = active && live != null ? live : formatPercent(m, book, progress);
        const text = value == null ? LABEL[m] : `${LABEL[m]}, ${value}% done`;
        const cls = active
          ? dark
            ? "bg-white text-zinc-900 shadow"
            : "bg-white text-zinc-900 shadow-sm dark:bg-zinc-600 dark:text-white"
          : dark
            ? "text-white/70 hover:bg-white/10 hover:text-white"
            : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white";
        const body = (
          <>
            <Ring value={value} medium={m} active={active} />
            <span className={compact ? "sr-only" : "pr-1.5 text-sm font-medium"}>{LABEL[m]}</span>
          </>
        );
        return active ? (
          <span key={m} aria-current="page" aria-label={text} title={text} className={`inline-flex items-center gap-1 rounded-full py-0.5 pl-0.5 transition-all duration-300 ${compact ? "pr-0.5" : ""} ${cls}`}>
            {body}
          </span>
        ) : (
          <Link
            key={m}
            href={`${HREF[m]}/${book.id}`}
            aria-label={text}
            title={text}
            className={`inline-flex items-center gap-1 rounded-full py-0.5 pl-0.5 transition-all duration-300 active:scale-95 ${compact ? "pr-0.5" : ""} ${cls}`}
            {...(m === "watch" && book.video_url ? {} : ticketPrefetchProps(book.id, KIND[m]))}
            onClick={() => track("format_switch", { book: book.id, from: current, to: m })}
          >
            {body}
          </Link>
        );
      })}
    </nav>
  );
}
