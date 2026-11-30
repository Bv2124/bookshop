"use client";

import { PAGE_SIZE } from "@/lib/api";
import { btnSecondary, muted } from "./ui";

export default function Pagination({
  count,
  page,
  onPageChange,
}: {
  count: number;
  page: number;
  onPageChange: (page: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  if (totalPages <= 1) return null;

  const start = (page - 1) * PAGE_SIZE + 1;
  const end = Math.min(page * PAGE_SIZE, count);

  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-4 pt-2">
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
          onClick={() => onPageChange(page - 1)}
        >
          ← Prev
        </button>
        <span className={`text-sm ${muted}`}>
          Page {page} / {totalPages}
        </span>
        <button
          type="button"
          className={btnSecondary}
          disabled={page >= totalPages}
          aria-label="Next page"
          onClick={() => onPageChange(page + 1)}
        >
          Next →
        </button>
      </div>
    </nav>
  );
}
