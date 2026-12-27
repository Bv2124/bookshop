"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { listAdminPublishers, publisherAction } from "@/lib/api";
import { friendlyError, serverMessage } from "@/lib/errors";
import type { AdminPublisherRow } from "@/lib/types";
import { Alert, Badge, btnDanger, btnPrimary, btnSecondary, card, input, label, muted, Skeleton, Spinner } from "@/components/ui";

/** Pending publisher applications, approved or rejected without leaving the page. */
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
  const [busyId, setBusyId] = useState<number | null>(null);
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [reason, setReason] = useState("");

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

  async function decide(p: AdminPublisherRow, run: () => Promise<unknown>, fallback: string) {
    setBusyId(p.id);
    setError(null);
    try {
      await run();
      setRejectingId(null);
      setReason("");
      load();
    } catch (err) {
      setError(serverMessage(err, fallback));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      aria-labelledby="queue-publishers"
      style={{ animationDelay: `${index * 60}ms` }}
      className={`${card} anim-fade-up flex flex-col p-5 transition-shadow duration-300 hover:shadow-md`}
    >
      <header className="mb-4 flex items-baseline justify-between gap-3">
        <h2 id="queue-publishers" className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">
          Publisher applications {rows && <span className={`text-xs font-normal ${muted}`}>({count} waiting)</span>}
        </h2>
        <Link href="/admin/publishers" className="shrink-0 text-xs text-zinc-500 underline transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100">All publishers</Link>
      </header>
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      {rows === null ? (
        <Skeleton className="h-20 w-full" />
      ) : rows.length === 0 ? (
        <p className={`text-sm ${muted}`}>No applications waiting. 🎉</p>
      ) : (
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {rows.map((p, i) => (
            <li
              key={p.id}
              style={{ animationDelay: `${index * 60 + 120 + Math.min(i, 6) * 40}ms` }}
              className="anim-fade-up -mx-2 rounded-md px-2 py-3 transition-colors hover:bg-zinc-50 first:pt-2 dark:hover:bg-zinc-800/40"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-zinc-900 dark:text-zinc-100">{p.display_name}</p>
                  <p className={`text-sm ${muted}`}>
                    {p.user.username} · {p.user.email || "no email"} ·{" "}
                    applied {new Date(p.created_at).toLocaleDateString()}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Badge tone={p.user.email_verified ? "green" : "amber"}>
                      {p.user.email_verified ? "Email verified" : "Email not verified"}
                    </Badge>
                    {p.book_count > 0 && <Badge tone="zinc">{p.book_count} book(s)</Badge>}
                  </div>
                </div>
                {rejectingId !== p.id && (
                  <div className="flex flex-wrap gap-2">
                    <Link href={`/admin/publishers/${p.id}`} className={btnSecondary}>Details</Link>
                    <button
                      className={btnPrimary}
                      disabled={busyId === p.id}
                      onClick={() => decide(p, () => publisherAction(p.id, "approve"), "Couldn't approve that publisher.")}
                    >
                      {busyId === p.id ? <Spinner /> : "Approve"}
                    </button>
                    <button className={btnSecondary} disabled={busyId === p.id} onClick={() => { setRejectingId(p.id); setReason(""); }}>
                      Reject…
                    </button>
                  </div>
                )}
              </div>
              {rejectingId === p.id && (
                <form
                  className="mt-3 space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void decide(p, () => publisherAction(p.id, "reject", reason.trim()), "Couldn't reject that application.");
                  }}
                >
                  <label className={label} htmlFor={`reason-${p.id}`}>Reason (the applicant will see this) *</label>
                  <textarea id={`reason-${p.id}`} className={`${input} min-h-16`} value={reason} required maxLength={300} autoFocus
                    onChange={(e) => setReason(e.target.value)} />
                  <div className="flex gap-2">
                    <button type="submit" className={btnDanger} disabled={busyId === p.id || !reason.trim()}>
                      {busyId === p.id ? <Spinner /> : "Reject application"}
                    </button>
                    <button type="button" className={btnSecondary} onClick={() => { setRejectingId(null); setReason(""); }}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
