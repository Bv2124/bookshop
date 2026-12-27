"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { listAdminPublishers } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import type { AdminPublisherRow } from "@/lib/types";
import { Alert, Badge, btnPrimary, card, muted, Skeleton } from "@/components/ui";

/** Card shell for a "waiting on you" queue: amber when something is waiting, so a
 *  queue of 12 never looks like a queue of 0 (Von Restorff). */
export function InboxCard({
  id,
  title,
  count,
  index,
  children,
}: {
  id: string;
  title: string;
  /** null while loading. */
  count: number | null;
  index: number;
  children: React.ReactNode;
}) {
  const waiting = (count ?? 0) > 0;
  return (
    <section
      aria-labelledby={id}
      style={{ animationDelay: `${index * 60}ms` }}
      className={`${card} anim-fade-up flex flex-col p-5 ${
        waiting ? "!border-amber-300 !bg-amber-50/60 dark:!border-amber-800/70 dark:!bg-amber-950/20" : ""
      }`}
    >
      <header className="mb-3 flex items-center justify-between gap-3">
        <h2 id={id} className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">{title}</h2>
        {count === null ? null : waiting ? <Badge tone="amber">{count} waiting</Badge> : <Badge tone="green">None waiting</Badge>}
      </header>
      {count === null ? <Skeleton className="h-16 w-full" /> : children}
    </section>
  );
}

/**
 * Summary of pending publisher applications. Decisions happen on the Publishers
 * page (filtered to Pending) and each publisher's detail page, not here, so there
 * is one review flow instead of two.
 */
export default function PublisherQueue({
  onChanged,
  index = 0,
}: {
  onChanged?: (pending: number) => void;
  /** Position on the page: staggers the entrance animation. */
  index?: number;
}) {
  const [rows, setRows] = useState<AdminPublisherRow[] | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    listAdminPublishers({ status: "pending" })
      .then((res) => {
        setRows(res.results);
        setCount(res.count);
        setError(null);
        onChanged?.(res.count);
      })
      .catch((err) => setError(friendlyError(err, "Couldn't load publisher applications.")));
  }, [onChanged]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <InboxCard id="queue-publishers" title="Publisher applications" count={rows ? count : null} index={index}>
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      {rows && rows.length === 0 && <p className={`text-sm ${muted}`}>No applications waiting.</p>}
      {rows && rows.length > 0 && (
        <>
          <ul className="mb-3 space-y-1.5 text-sm">
            {rows.slice(0, 3).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2">
                <Link href={`/admin/publishers/${p.id}`} className="font-medium text-zinc-900 hover:underline dark:text-zinc-100">
                  {p.display_name}
                </Link>
                <span className={`text-xs ${muted}`}>applied {new Date(p.created_at).toLocaleDateString()}</span>
                {!p.user.email_verified && <Badge tone="amber">Email not verified</Badge>}
              </li>
            ))}
          </ul>
          {count > 3 && <p className={`mb-3 text-xs ${muted}`}>and {count - 3} more</p>}
          <Link href="/admin/publishers?status=pending" className={btnPrimary}>Review applications →</Link>
        </>
      )}
    </InboxCard>
  );
}
