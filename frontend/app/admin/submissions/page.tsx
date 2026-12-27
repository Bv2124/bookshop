"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { approveSubmission, listBookSubmissions, rejectSubmission } from "@/lib/api";
import { friendlyError, serverMessage } from "@/lib/errors";
import { formatPrice } from "@/lib/format";
import type { BookSubmission, ReviewStatus } from "@/lib/types";
import BookCover from "@/components/BookCover";
import Pagination from "@/components/Pagination";
import { ReviewStatusBadge } from "@/components/publisher/StatusBadge";
import { PageHeader } from "@/components/PageKit";
import { Alert, Badge, btnDanger, btnPrimary, btnSecondary, card, input, label, muted, PageLoader, Spinner } from "@/components/ui";

const TABS: { value: ReviewStatus; label: string }[] = [
  { value: "pending", label: "Waiting for review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
];

export default function AdminSubmissionsPage() {
  const [status, setStatus] = useState<ReviewStatus>("pending");
  const [items, setItems] = useState<BookSubmission[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    listBookSubmissions({ page, status })
      .then((res) => {
        setItems(res.results);
        setCount(res.count);
        setError(null);
      })
      .catch((err) => setError(friendlyError(err, "Couldn't load submissions.")))
      .finally(() => setLoading(false));
  }, [page, status]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function decide(b: BookSubmission, fn: () => Promise<unknown>, fallback: string) {
    setBusyId(b.id);
    setError(null);
    try {
      await fn();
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
    <div className="space-y-4">
      <PageHeader
        className="!mb-2"
        title="Book submissions"
        subtitle="Books from publishers go live only after you approve them. Rejecting needs a note the publisher will see."
      />

      {error && <Alert>{error}</Alert>}

      {/* Status tabs head the same card as the queue, so filter and results read as one block. */}
      <div
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up overflow-hidden transition-shadow duration-300 hover:shadow-md`}
      >
      <div role="tablist" aria-label="Filter by review status" className="flex flex-wrap gap-1 border-b border-zinc-100 p-3 dark:border-zinc-800">
        {TABS.map((t) => (
          <button
            key={t.value}
            role="tab"
            aria-selected={status === t.value}
            onClick={() => {
              setPage(1);
              setStatus(t.value);
            }}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              status === t.value
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <PageLoader />
      ) : items.length === 0 ? (
        <div className={`py-16 text-center text-sm ${muted}`}>
          {status === "pending" ? "Nothing waiting — you're all caught up." : "No books here."}
        </div>
      ) : (
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {items.map((b, i) => (
            <li
              key={b.id}
              style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}
              className="anim-fade-up flex flex-col gap-4 p-4 transition-colors hover:bg-zinc-50/60 sm:flex-row dark:hover:bg-zinc-800/30"
            >
              <BookCover src={b.cover_thumb ?? b.cover_image} title={b.title} className="h-36 w-28 shrink-0 rounded-md" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">{b.title}</h2>
                  <ReviewStatusBadge status={b.review_status} />
                </div>
                <p className={`text-sm ${muted}`}>
                  by {b.author_name} · {formatPrice(b.price)} · from{" "}
                  <Link href={`/admin/publishers/${b.publisher.id}`} className="underline">{b.publisher.display_name}</Link>{" "}
                  · submitted {new Date(b.created_at).toLocaleDateString()}
                </p>
                <div className="flex flex-wrap gap-1">
                  {b.has_pdf && <Badge tone="zinc">PDF</Badge>}
                  {b.has_audio && <Badge tone="zinc">Audio</Badge>}
                  {b.has_video && <Badge tone="zinc">Video</Badge>}
                  {b.video_url && <Badge tone="zinc">Video link</Badge>}
                  {!b.cover_image && <Badge tone="amber">No cover</Badge>}
                  {!b.has_pdf && !b.has_audio && !b.has_video && !b.video_url && <Badge tone="red">No content files</Badge>}
                </div>
                {b.description && (
                  <p className="line-clamp-4 whitespace-pre-line text-sm text-zinc-700 dark:text-zinc-300">{b.description}</p>
                )}
                {b.review_status === "rejected" && b.review_note && (
                  <p className="text-sm text-red-600 dark:text-red-400">Note sent: {b.review_note}</p>
                )}

                {rejectingId === b.id ? (
                  <form
                    className="space-y-2 pt-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void decide(b, () => rejectSubmission(b.id, note.trim()), "Couldn't reject that book.");
                    }}
                  >
                    <label className={label} htmlFor={`note-${b.id}`}>What should the publisher change? *</label>
                    <textarea id={`note-${b.id}`} className={`${input} min-h-20`} value={note} required maxLength={300} autoFocus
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
                  <div className="flex flex-wrap gap-2 pt-1">
                    {b.review_status !== "approved" && (
                      <button
                        className={btnPrimary}
                        disabled={busyId === b.id}
                        onClick={() => decide(b, () => approveSubmission(b.id), "Couldn't approve that book.")}
                      >
                        {busyId === b.id ? <Spinner /> : "Approve & publish"}
                      </button>
                    )}
                    {b.review_status !== "rejected" && (
                      <button className={btnSecondary} disabled={busyId === b.id} onClick={() => { setRejectingId(b.id); setNote(""); }}>
                        Reject…
                      </button>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      </div>
      <Pagination count={count} page={page} onPageChange={setPage} />
    </div>
  );
}
