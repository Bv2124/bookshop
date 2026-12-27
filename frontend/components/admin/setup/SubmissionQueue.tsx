"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { listBookSubmissions } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import type { BookSubmission } from "@/lib/types";
import BookCover from "@/components/BookCover";
import { InboxCard } from "./PublisherQueue";
import { Alert, btnPrimary, muted } from "@/components/ui";

/**
 * Summary of books waiting for review. Decisions are made in ONE place, the
 * Book submissions inbox (/admin/submissions), so this only counts and links
 * (Occam: no second copy of the review queue).
 */
export default function SubmissionQueue({
  onChanged,
  index = 0,
}: {
  onChanged?: (pending: number) => void;
  /** Position on the page: staggers the entrance animation. */
  index?: number;
}) {
  const [rows, setRows] = useState<BookSubmission[] | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    listBookSubmissions({ status: "pending" })
      .then((res) => {
        setRows(res.results);
        setCount(res.count);
        setError(null);
        onChanged?.(res.count);
      })
      .catch((err) => setError(friendlyError(err, "Couldn't load book submissions.")));
  }, [onChanged]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <InboxCard id="queue-books" title="Books waiting for review" count={rows ? count : null} index={index}>
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      {rows && rows.length === 0 && <p className={`text-sm ${muted}`}>No books waiting. You&apos;re all caught up.</p>}
      {rows && rows.length > 0 && (
        <>
          <ul className="mb-3 space-y-2">
            {rows.slice(0, 3).map((b) => (
              <li key={b.id} className="flex items-center gap-3 text-sm">
                <BookCover src={b.cover_thumb ?? b.cover_image} title={b.title} className="h-10 w-7 shrink-0 rounded" />
                <span className="min-w-0">
                  <span className="block truncate font-medium text-zinc-900 dark:text-zinc-100">{b.title}</span>
                  <span className={`block truncate text-xs ${muted}`}>from {b.publisher.display_name}</span>
                </span>
              </li>
            ))}
          </ul>
          {count > 3 && <p className={`mb-3 text-xs ${muted}`}>and {count - 3} more</p>}
          <Link href="/admin/submissions" className={btnPrimary}>Review books →</Link>
        </>
      )}
    </InboxCard>
  );
}
