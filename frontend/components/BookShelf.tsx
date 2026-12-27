"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Book } from "@/lib/types";
import ShelfCard from "./ShelfCard";

/**
 * A horizontally-scrolling row of books — the Spotify "shelf" pattern.
 *
 * - `href` adds a "See all →" link to the full, filtered list.
 * - Large arrow buttons sit on the row's edges (from `sm` up) and are disabled at
 *   either end, so a click always visibly does something.
 * - On phones the row fades out at the edge it can still scroll towards, a cue
 *   that there is more to swipe to.
 */
export default function BookShelf({
  title,
  subtitle,
  books,
  href,
}: {
  title: string;
  subtitle?: string;
  books: Book[];
  /** Where "See all →" goes (omit for no link). */
  href?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const measure = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setEdges({ start: el.scrollLeft <= 4, end: el.scrollLeft >= max - 4 });
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [measure, books.length]);

  function scroll(dir: 1 | -1) {
    const el = trackRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  }

  if (books.length === 0) return null;

  const arrow =
    "absolute top-[38%] z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-zinc-800 shadow-lg ring-1 ring-zinc-900/10 transition hover:bg-white disabled:pointer-events-none disabled:opacity-0 sm:flex dark:bg-zinc-800/95 dark:text-white dark:ring-white/10 dark:hover:bg-zinc-700";
  // Fade the side(s) that still have books beyond them.
  const mask = !edges.end
    ? "[mask-image:linear-gradient(to_right,#000_85%,transparent)] sm:[mask-image:none]"
    : "";

  return (
    <section className="relative">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-zinc-900 dark:text-white">{title}</h2>
          {subtitle && <p className="text-sm text-zinc-500 dark:text-zinc-400">{subtitle}</p>}
        </div>
        {href && (
          <Link
            href={href}
            className="inline-flex min-h-11 shrink-0 items-center rounded-md px-1 text-sm font-semibold text-violet-700 underline-offset-4 hover:underline sm:min-h-9 dark:text-violet-300"
          >
            See all <span aria-hidden>&nbsp;→</span>
          </Link>
        )}
      </div>

      <div className="relative">
        <button
          type="button"
          onClick={() => scroll(-1)}
          disabled={edges.start}
          className={`${arrow} -left-3`}
          aria-label={`Scroll ${title} left`}
        >
          <Chevron dir="left" />
        </button>
        <div
          ref={trackRef}
          className={`flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${mask}`}
        >
          {books.map((book) => (
            <ShelfCard key={book.id} book={book} />
          ))}
        </div>
        <button
          type="button"
          onClick={() => scroll(1)}
          disabled={edges.end}
          className={`${arrow} -right-3`}
          aria-label={`Scroll ${title} right`}
        >
          <Chevron dir="right" />
        </button>
      </div>
      {!edges.end && (
        <p aria-hidden className="mt-1 text-xs text-zinc-500 sm:hidden dark:text-zinc-400">
          Swipe for more →
        </p>
      )}
    </section>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={dir === "left" ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"} />
    </svg>
  );
}
