"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { approveSubmission, listBookSubmissions, rejectSubmission } from "@/lib/api";
import { friendlyError, serverMessage } from "@/lib/errors";
import { formatPrice } from "@/lib/format";
import type { BookSubmission, ReviewStatus, SubmissionChange } from "@/lib/types";
import BookCover from "@/components/BookCover";
import Pagination from "@/components/Pagination";
import { ReviewStatusBadge } from "@/components/publisher/StatusBadge";
import { PageHeader } from "@/components/PageKit";
import { toast } from "@/lib/toast";
import { IconExternal } from "@/components/admin/icons";
import { CardFooter, FilterPills, rowBtn, TableShell } from "@/components/admin/TableKit";
import { Alert, Badge, btnDanger, btnPrimary, btnSecondary, card, input, label, muted, Spinner } from "@/components/ui";

const SORTS: { value: string; label: string }[] = [
  { value: "created_at", label: "Oldest first" },
  { value: "-created_at", label: "Newest first" },
  { value: "-updated_at", label: "Recently updated" },
  { value: "title", label: "Title A–Z" },
];

const TABS: { value: ReviewStatus; label: string }[] = [
  { value: "pending", label: "Waiting for review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
];

/** "Price ₹199 → ₹249", "PDF replaced", "Description edited". */
function describeChange(c: SubmissionChange): string {
  if (c.before === null) return `${c.label} ${c.after}`;
  if (c.field === "description") return `${c.label} edited`;
  if (c.field === "price") return `${c.label} ${formatPrice(c.before)} → ${formatPrice(c.after)}`;
  return `${c.label} “${c.before || "—"}” → “${c.after || "—"}”`;
}

export default function AdminSubmissionsPage() {
  const [status, setStatus] = useState<ReviewStatus>("pending");
  const [items, setItems] = useState<BookSubmission[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  // Oldest first by default: the queue is worked first-come, first-served.
  const [ordering, setOrdering] = useState("created_at");
  const [error, setError] = useState<string | null>(null);
  const latestRequest = useRef(0);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(() => {
    const request = ++latestRequest.current;
    setLoading(true);
    listBookSubmissions({ page, status, ordering })
      .then((res) => {
        if (request !== latestRequest.current) return;
        setItems(res.results);
        setCount(res.count);
        setError(null);
        setLoaded(true);
      })
      .catch((err) => {
        if (request === latestRequest.current) setError(friendlyError(err, "Couldn't load submissions."));
      })
      .finally(() => {
        if (request === latestRequest.current) setLoading(false);
      });
  }, [page, status, ordering]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function decide(b: BookSubmission, fn: () => Promise<unknown>, fallback: string, done: string) {
    setBusyId(b.id);
    setError(null);
    try {
      await fn();
      setRejectingId(null);
      setNote("");
      // Say what happened instead of letting the row silently vanish (Feedback).
      toast(done, {
        tone: "success",
        action: { label: "View book", href: `/books/${b.id}` },
      });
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
        className={`${card} anim-fade-up overflow-hidden`}
      >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 p-3 dark:border-zinc-800">
        <FilterPills
          label="Filter by review status"
          options={TABS.map((t) => (t.value === status ? { ...t, count: t.value === "pending" ? count : undefined } : t))}
          value={status}
          onChange={(v) => {
            setPage(1);
            setStatus(v);
          }}
        />
        <label className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
          Sort
          <select
            className={`${input} min-h-11 w-auto sm:min-h-9`}
            value={ordering}
            onChange={(e) => {
              setPage(1);
              setOrdering(e.target.value);
            }}
          >
            {SORTS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
      </div>

      <TableShell
        loading={loading}
        initial={!loaded && loading}
        empty={
          items.length === 0 ? (
            <div className={`py-16 text-center text-sm ${muted}`}>
              {status === "pending" ? "Nothing waiting. You're all caught up." : "No books here."}
            </div>
          ) : undefined
        }
      >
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
                  {b.changes_since_approval === null && b.review_status !== "approved" && (
                    <Badge tone="violet">New submission</Badge>
                  )}
                </div>
                <p className={`text-sm ${muted}`}>
                  by {b.author_name} · {formatPrice(b.price)} · from{" "}
                  <Link href={`/admin/publishers/${b.publisher.id}`} className="underline">{b.publisher.display_name}</Link>{" "}
                  · submitted {new Date(b.created_at).toLocaleDateString()}
                </p>
                {/* A resubmission: say exactly what moved since the version that was approved. */}
                {b.review_status !== "approved" && b.changes_since_approval && b.changes_since_approval.length > 0 && (
                  <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                    <span className="font-semibold">Changed since last approval:</span>{" "}
                    {b.changes_since_approval.map(describeChange).join(", ")}
                  </p>
                )}
                <div className="flex flex-wrap gap-1">
                  {b.has_pdf && <Badge tone="zinc">PDF</Badge>}
                  {b.has_audio && <Badge tone="zinc">Audio</Badge>}
                  {b.has_video && <Badge tone="zinc">Video</Badge>}
                  {b.video_url && <Badge tone="zinc">Video link</Badge>}
                  {!b.cover_image && <Badge tone="amber">No cover</Badge>}
                  {!b.has_pdf && !b.has_audio && !b.has_video && !b.video_url && <Badge tone="red">No content files</Badge>}
                </div>
                {/* Staff can open any book, so reviewers check the actual files (Recognition). */}
                <div className="flex flex-wrap gap-1.5" aria-label={`Preview ${b.title}`} role="group">
                  <Link href={`/books/${b.id}`} target="_blank" className={rowBtn}>
                    Store page <IconExternal className="h-3 w-3" />
                  </Link>
                  {b.has_pdf && (
                    <Link href={`/read/${b.id}`} target="_blank" className={rowBtn}>
                      Open PDF <IconExternal className="h-3 w-3" />
                    </Link>
                  )}
                  {b.has_audio && (
                    <Link href={`/listen/${b.id}`} target="_blank" className={rowBtn}>
                      Play audio <IconExternal className="h-3 w-3" />
                    </Link>
                  )}
                  {(b.has_video || b.video_url) && (
                    <Link href={`/watch/${b.id}`} target="_blank" className={rowBtn}>
                      Watch video <IconExternal className="h-3 w-3" />
                    </Link>
                  )}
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
                      void decide(b, () => rejectSubmission(b.id, note.trim()), "Couldn't reject that book.", `“${b.title}” sent back to ${b.publisher.display_name} with your note.`);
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
                        onClick={() => decide(b, () => approveSubmission(b.id), "Couldn't approve that book.", `“${b.title}” approved and live in the store.`)}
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
      </TableShell>
      <CardFooter>
        <Pagination count={count} page={page} onPageChange={setPage} />
      </CardFooter>
      </div>
    </div>
  );
}
