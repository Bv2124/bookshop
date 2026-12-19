"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { deleteMyBook, listMyBooks, setMyBookLive, submitMyBook } from "@/lib/api";
import { friendlyError, serverMessage } from "@/lib/errors";
import { formatPrice } from "@/lib/format";
import type { PublisherBook, ReviewStatus } from "@/lib/types";
import BookCover from "@/components/BookCover";
import Pagination from "@/components/Pagination";
import { ReviewStatusBadge } from "@/components/publisher/StatusBadge";
import { Alert, Badge, btnPrimary, btnSecondary, card, input, muted, PageLoader } from "@/components/ui";

const FILTERS: { value: ReviewStatus | ""; label: string }[] = [
  { value: "", label: "All" },
  { value: "draft", label: "Drafts" },
  { value: "pending", label: "In review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Changes requested" },
];

function BooksInner() {
  const params = useSearchParams();
  const initial = params.get("status") as ReviewStatus | null;
  const saved = params.get("saved");

  const [books, setBooks] = useState<PublisherBook[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<ReviewStatus | "">(
    FILTERS.some((f) => f.value === initial) ? (initial ?? "") : ""
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    listMyBooks({ page, search, review_status: status })
      .then((res) => {
        setBooks(res.results);
        setCount(res.count);
        setError(null);
      })
      .catch((err) => setError(friendlyError(err, "Couldn't load your books.")))
      .finally(() => setLoading(false));
  }, [page, search, status]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  async function act(book: PublisherBook, fn: () => Promise<unknown>, fallback: string) {
    setBusyId(book.id);
    setError(null);
    try {
      await fn();
      load();
    } catch (err) {
      setError(serverMessage(err, fallback));
    } finally {
      setBusyId(null);
    }
  }

  /** Publish / unpublish: optimistic, rolled back with an inline error on failure. */
  async function toggleLive(book: PublisherBook) {
    const next = !book.is_published;
    const setFlag = (value: boolean) =>
      setBooks((prev) => prev.map((b) => (b.id === book.id ? { ...b, is_published: value } : b)));
    setBusyId(book.id);
    setError(null);
    setFlag(next);
    try {
      const saved = await setMyBookLive(book.id, next);
      setBooks((prev) => prev.map((b) => (b.id === book.id ? saved : b)));
    } catch (err) {
      setFlag(book.is_published);
      setError(serverMessage(err, "Couldn't update that book."));
    } finally {
      setBusyId(null);
    }
  }

  function remove(book: PublisherBook) {
    if (!window.confirm(`Delete “${book.title}”? This can't be undone.`)) return;
    void act(book, () => deleteMyBook(book.id), "Couldn't delete that book.");
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">My books</h1>
          <p className={`text-sm ${muted}`}>{count} {count === 1 ? "book" : "books"}</p>
        </div>
        <Link href="/publisher/books/new" className={btnPrimary}>➕ Add a book</Link>
      </div>

      {saved && (
        <div className="mb-4">
          <Alert kind="info">
            {saved === "submitted"
              ? "Sent for review. We'll email you when an admin has decided."
              : "Saved as a draft. Send it for review when you're ready."}
          </Alert>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input
          className={`${input} max-w-xs`}
          placeholder="Search by title…"
          aria-label="Search your books"
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
        />
        <select
          className={`${input} w-auto`}
          aria-label="Filter by review status"
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value as ReviewStatus | "");
          }}
        >
          {FILTERS.map((f) => (
            <option key={f.value} value={f.value}>{f.label}</option>
          ))}
        </select>
      </div>

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}

      <div className={`${card} overflow-x-auto`}>
        {loading ? (
          <PageLoader />
        ) : books.length === 0 ? (
          <p className={`py-16 text-center text-sm ${muted}`}>
            No books here yet.{" "}
            <Link href="/publisher/books/new" className="font-medium underline">Add your first book</Link>.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Book</th>
                <th className="px-4 py-3 font-medium">Price</th>
                <th className="px-4 py-3 font-medium">Review</th>
                <th className="px-4 py-3 font-medium">Store</th>
                <th className="px-4 py-3 text-right font-medium">Sold</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {books.map((b) => (
                <tr key={b.id} className="align-top hover:bg-zinc-50/60 dark:hover:bg-zinc-800/40">
                  <td className="px-4 py-3">
                    <div className="flex items-start gap-3">
                      <BookCover src={b.cover_thumb ?? b.cover_image} title={b.title} className="h-14 w-10 shrink-0 rounded" />
                      <div>
                        <Link href={`/publisher/books/${b.id}/edit`} className="font-medium text-zinc-900 hover:underline dark:text-zinc-100">
                          {b.title}
                        </Link>
                        <p className={`text-xs ${muted}`}>{b.author_name}</p>
                        {b.review_status === "rejected" && b.review_note && (
                          <p className="mt-1 max-w-xs text-xs text-red-600 dark:text-red-400">{b.review_note}</p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatPrice(b.price)}</td>
                  <td className="px-4 py-3"><ReviewStatusBadge status={b.review_status} /></td>
                  <td className="px-4 py-3">
                    {b.is_published ? <Badge tone="green">Live</Badge> : <Badge tone="zinc">Hidden</Badge>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{b.sales_count}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Link href={`/publisher/books/${b.id}/edit`} className={`${btnSecondary} !px-2.5 !py-1 text-xs`}>
                        Edit
                      </Link>
                      {(b.review_status === "draft" || b.review_status === "rejected") && (
                        <button
                          className={`${btnPrimary} !px-2.5 !py-1 text-xs`}
                          disabled={busyId === b.id}
                          onClick={() => act(b, () => submitMyBook(b.id), "Couldn't send that book for review.")}
                        >
                          Send for review
                        </button>
                      )}
                      {b.review_status === "approved" && (
                        <button
                          className={`${btnSecondary} !px-2.5 !py-1 text-xs`}
                          disabled={busyId === b.id}
                          onClick={() => toggleLive(b)}
                        >
                          {b.is_published ? "Unpublish" : "Publish"}
                        </button>
                      )}
                      {b.review_status !== "pending" && (
                        <button
                          className={`${btnSecondary} !px-2.5 !py-1 text-xs text-red-600 dark:text-red-400`}
                          disabled={busyId === b.id}
                          onClick={() => remove(b)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Pagination count={count} page={page} onPageChange={setPage} />
    </div>
  );
}

export default function PublisherBooksPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={<PageLoader />}>
      <BooksInner />
    </Suspense>
  );
}
