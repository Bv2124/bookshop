"use client";

import { PAGE_SIZE } from "@/lib/api";
import { btnSecondary, muted } from "./ui";

/** Bring the top of the list back into view after a page change, so "Next" visibly
 *  does something (the new page would otherwise load off-screen, above the reader). */
export function scrollToResults(targetId?: string) {
  if (typeof window === "undefined") return;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const behavior: ScrollBehavior = reduce ? "auto" : "smooth";
  const el = targetId ? document.getElementById(targetId) : null;
  if (el) {
    // Only scroll up: if the list top is already on screen there's nothing to do.
    if (el.getBoundingClientRect().top < 0) el.scrollIntoView({ behavior, block: "start" });
  } else if (window.scrollY > 0) {
    window.scrollTo({ top: 0, behavior });
  }
}

export default function Pagination({
  count,
  page,
  onPageChange,
  scrollTargetId,
  pageSize = PAGE_SIZE,
}: {
  count: number;
  page: number;
  onPageChange: (page: number) => void;
  /** Element to scroll back to after a page change (default: the top of the page).
   *  Give it a `scroll-mt-*` so the sticky header doesn't cover it. */
  scrollTargetId?: string;
  pageSize?: number;
}) {
  const totalPages = Math.max(1, Math.ceil(count / pageSize));
  if (totalPages <= 1) return null;

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, count);
  const go = (p: number) => {
    onPageChange(p);
    scrollToResults(scrollTargetId);
  };

  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-2">
      <p className={`text-sm ${muted}`}>
        Showing <span className="font-medium text-zinc-700 dark:text-zinc-300">{start}</span>–
        <span className="font-medium text-zinc-700 dark:text-zinc-300">{end}</span> of{" "}
        <span className="font-medium text-zinc-700 dark:text-zinc-300">{count}</span>
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={btnSecondary}
          disabled={page <= 1}
          aria-label="Previous page"
          onClick={() => go(page - 1)}
        >
          ← Prev
        </button>
        <span className={`text-sm ${muted}`} aria-current="page">
          Page {page} / {totalPages}
        </span>
        <button
          type="button"
          className={btnSecondary}
          disabled={page >= totalPages}
          aria-label="Next page"
          onClick={() => go(page + 1)}
        >
          Next →
        </button>
      </div>
    </nav>
  );
}
