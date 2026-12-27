"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { approveSubmission, listBookSubmissions, rejectSubmission } from "@/lib/api";
import { friendlyError, serverMessage } from "@/lib/errors";
import { formatPrice } from "@/lib/format";
import type { BookSubmission } from "@/lib/types";
import BookCover from "@/components/BookCover";
import { Alert, Badge, btnDanger, btnPrimary, btnSecondary, card, input, label, muted, Skeleton, Spinner } from "@/components/ui";

/** Books publishers submitted for review: approve & publish, or send back with a note. */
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
  const [busyId, setBusyId] = useState<number | null>(null);
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [note, setNote] = useState("");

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

  async function decide(b: BookSubmission, run: () => Promise<unknown>, fallback: string) {
    setBusyId(b.id);
    setError(null);
    try {
      await run();
      setRejectingId(null);
      setNote("");
      load();
    } catch (err) {
      setError(serverMessage(err, fallback));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      aria-labelledby="queue-books"
      style={{ animationDelay: `${index * 60}ms` }}
      className={`${card} anim-fade-up flex flex-col p-5 transition-shadow duration-300 hover:shadow-md`}
    >
      <header className="mb-4 flex items-baseline justify-between gap-3">
        <h2 id="queue-books" className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">
          Books waiting for review {rows && <span className={`text-xs font-normal ${muted}`}>({count} waiting)</span>}
        </h2>
        <Link href="/admin/submissions" className="shrink-0 text-xs text-zinc-500 underline transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100">Full review page</Link>
      </header>
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      {rows === null ? (
        <Skeleton className="h-20 w-full" />
      ) : rows.length === 0 ? (
        <p className={`text-sm ${muted}`}>No books waiting. 🎉</p>
      ) : (
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {rows.map((b, i) => (
            <li
              key={b.id}
              style={{ animationDelay: `${index * 60 + 120 + Math.min(i, 6) * 40}ms` }}
              className="anim-fade-up -mx-2 rounded-md px-2 py-3 transition-colors hover:bg-zinc-50 first:pt-2 dark:hover:bg-zinc-800/40 flex gap-4"
            >
              <BookCover src={b.cover_thumb ?? b.cover_image} title={b.title} className="h-24 w-16 shrink-0 rounded-md" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-zinc-900 dark:text-zinc-100">{b.title}</p>
                <p className={`text-sm ${muted}`}>
                  by {b.author_name} · {formatPrice(b.price)} · from{" "}
                  <Link href={`/admin/publishers/${b.publisher.id}`} className="underline">{b.publisher.display_name}</Link>
                </p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {b.has_pdf && <Badge tone="zinc">PDF</Badge>}
                  {b.has_audio && <Badge tone="zinc">Audio</Badge>}
                  {(b.has_video || b.video_url) && <Badge tone="zinc">Video</Badge>}
                  {!b.cover_image && <Badge tone="amber">No cover</Badge>}
                  {!b.has_pdf && !b.has_audio && !b.has_video && !b.video_url && <Badge tone="red">No content files</Badge>}
                </div>
                {rejectingId === b.id ? (
                  <form
                    className="mt-3 space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void decide(b, () => rejectSubmission(b.id, note.trim()), "Couldn't reject that book.");
                    }}
                  >
                    <label className={label} htmlFor={`note-${b.id}`}>What should the publisher change? *</label>
                    <textarea id={`note-${b.id}`} className={`${input} min-h-16`} value={note} required maxLength={300} autoFocus
                      onChange={(e) => setNote(e.target.value)} />
                    <div className="flex gap-2">
                      <button type="submit" className={btnDanger} disabled={busyId === b.id || !note.trim()}>
                        {busyId === b.id ? <Spinner /> : "Reject with note"}
                      </button>
                      <button type="button" className={btnSecondary} onClick={() => { setRejectingId(null); setNote(""); }}>
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      className={btnPrimary}
                      disabled={busyId === b.id}
                      onClick={() => decide(b, () => approveSubmission(b.id), "Couldn't approve that book.")}
                    >
                      {busyId === b.id ? <Spinner /> : "Approve & publish"}
                    </button>
                    <button className={btnSecondary} disabled={busyId === b.id} onClick={() => { setRejectingId(b.id); setNote(""); }}>
                      Reject…
                    </button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
