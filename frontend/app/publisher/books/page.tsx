"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { deleteMyBook, listMyBooks, setMyBookLive, submitMyBook } from "@/lib/api";
import { friendlyError, serverMessage } from "@/lib/errors";
import { formatPrice } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { PublisherBook, ReviewStatus } from "@/lib/types";
import BookCover from "@/components/BookCover";
import Pagination from "@/components/Pagination";
import { PublisherBookStatusBadge } from "@/components/publisher/StatusBadge";
import { tbodyCls, theadCls } from "@/components/publisher/ReportTable";
import { IconPlus } from "@/components/admin/icons";
import {
  CardFooter,
  FilterPills,
  RowActions,
  rowBtn,
  rowBtnDanger,
  rowBtnPrimary,
  SearchInput,
  TableShell,
} from "@/components/admin/TableKit";
import { PageHeader } from "@/components/PageKit";
import { Alert, btnPrimary, card, muted, PageLoader } from "@/components/ui";

const FILTERS: { value: ReviewStatus | ""; label: string }[] = [
  { value: "", label: "All" },
  { value: "draft", label: "Drafts" },
  { value: "pending", label: "In review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Changes requested" },
];

/** Client-side copy of the server rule: a book needs something to read, hear or watch. */
const hasContent = (b: PublisherBook) => b.has_pdf || b.has_audio || b.has_video || Boolean(b.video_url);

function BooksInner() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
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
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const latestRequest = useRef(0);

  // Arriving from the form: say what happened once, then clean the URL.
  useEffect(() => {
    if (!saved) return;
    toast(
      saved === "submitted"
        ? "Sent for review. We'll email you the decision."
        : "Saved as a draft. Send it for review when you're ready.",
      { tone: "success" }
    );
    const next = new URLSearchParams(params.toString());
    next.delete("saved");
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  }, [saved, params, pathname, router]);

  const load = useCallback(() => {
    const request = ++latestRequest.current;
    setLoading(true);
    listMyBooks({ page, search, review_status: status })
      .then((res) => {
        if (request !== latestRequest.current) return; // a newer search is in flight
        setBooks(res.results);
        setCount(res.count);
        setError(null);
        setLoaded(true);
      })
      .catch((err) => {
        if (request === latestRequest.current) setError(friendlyError(err, "Couldn't load your books."));
      })
      .finally(() => {
        if (request === latestRequest.current) setLoading(false);
      });
  }, [page, search, status]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  async function act(book: PublisherBook, fn: () => Promise<unknown>, fallback: string, done: string) {
    setBusyId(book.id);
    setError(null);
    try {
      await fn();
      toast(done, { tone: "success" });
      load();
    } catch (err) {
      setError(serverMessage(err, fallback));
    } finally {
      setBusyId(null);
    }
  }

  function sendForReview(b: PublisherBook) {
    if (!hasContent(b)) {
      setError(`“${b.title}” needs a PDF, an audiobook or a video before it can be reviewed. Edit it to add one.`);
      return;
    }
    void act(b, () => submitMyBook(b.id), "Couldn't send that book for review.",
      `“${b.title}” sent for review. We'll email you the decision.`);
  }

  /** Publish / unpublish: optimistic, rolled back on failure, Undo in the toast. */
  async function setLive(book: PublisherBook, next: boolean, quiet = false) {
    const setFlag = (value: boolean) =>
      setBooks((prev) => prev.map((b) => (b.id === book.id ? { ...b, is_published: value } : b)));
    setBusyId(book.id);
    setError(null);
    setFlag(next);
    try {
      const fresh = await setMyBookLive(book.id, next);
      setBooks((prev) => prev.map((b) => (b.id === book.id ? fresh : b)));
      if (!quiet) {
        toast(next ? `“${book.title}” is back on sale.` : `“${book.title}” is hidden from the store.`, {
          tone: "success",
          action: { label: "Undo", onClick: () => void setLive(fresh, !next, true) },
        });
      }
    } catch (err) {
      setFlag(!next);
      setError(serverMessage(err, "Couldn't update that book."));
    } finally {
      setBusyId(null);
    }
  }

  function remove(book: PublisherBook) {
    if (!window.confirm(`Delete “${book.title}”? This can't be undone.`)) return;
    void act(book, () => deleteMyBook(book.id), "Couldn't delete that book.", `“${book.title}” deleted.`);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        className="!mb-2"
        title="My books"
        subtitle={`${count} ${count === 1 ? "book" : "books"}`}
        actions={
          <Link href="/publisher/books/new" className={btnPrimary}>
            <IconPlus /> Add a book
          </Link>
        }
      />

      {error && <Alert>{error}</Alert>}

      {/* Filters, table and pager share one card, so the toolbar reads as the table's own header. */}
      <div style={{ animationDelay: "60ms" }} className={`${card} anim-fade-up overflow-hidden`}>
        <div className="flex flex-wrap items-center gap-3 p-4">
          <SearchInput
            label="Search your books"
            placeholder="Search by title…"
            className="max-w-xs"
            value={search}
            onChange={(v) => {
              setPage(1);
              setSearch(v);
            }}
          />
          <FilterPills
            label="Filter by status"
            options={FILTERS}
            value={status}
            onChange={(v) => {
              setPage(1);
              setStatus(v);
            }}
          />
        </div>

        <div className="overflow-x-auto">
          <TableShell
            loading={loading}
            initial={!loaded && loading}
            empty={
              books.length === 0 ? (
                <p className={`py-16 text-center text-sm ${muted}`}>
                  {search || status ? "No books match." : "No books here yet."}{" "}
                  <Link href="/publisher/books/new" className="font-medium underline">Add a book</Link>
                </p>
              ) : undefined
            }
          >
            <table className="w-full text-sm">
              <thead className={theadCls}>
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Book</th>
                  <th scope="col" className="px-4 py-3 font-medium">Price</th>
                  <th scope="col" className="px-4 py-3 font-medium">Status</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Sold</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className={tbodyCls}>
                {books.map((b) => {
                  const busy = busyId === b.id;
                  return (
                    <tr key={b.id} className="align-top">
                      <td className="px-4 py-3">
                        <div className="flex items-start gap-3">
                          <BookCover src={b.cover_thumb ?? b.cover_image} title={b.title} className="h-14 w-10 shrink-0 rounded" />
                          <div>
                            <Link href={`/publisher/books/${b.id}/edit`} className="font-medium text-zinc-900 hover:underline dark:text-zinc-100">
                              {b.title}
                            </Link>
                            <p className={`text-xs ${muted}`}>{b.author_name}</p>
                            {b.review_status === "rejected" && b.review_note && (
                              <p className="mt-1 max-w-xs text-xs text-red-600 dark:text-red-400">Reviewer: {b.review_note}</p>
                            )}
                            {(b.review_status === "draft" || b.review_status === "rejected") && !hasContent(b) && (
                              <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">Add a PDF, audio or video to send it for review.</p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatPrice(b.price)}</td>
                      <td className="px-4 py-3"><PublisherBookStatusBadge book={b} /></td>
                      <td className="px-4 py-3 text-right tabular-nums">{b.sales_count}</td>
                      <td className="px-4 py-3">
                        <RowActions
                          danger={
                            b.review_status !== "pending" && (
                              <button className={rowBtnDanger} disabled={busy} onClick={() => remove(b)}
                                aria-label={`Delete ${b.title}`}>
                                Delete
                              </button>
                            )
                          }
                        >
                          <Link href={`/publisher/books/${b.id}/edit`} className={rowBtn} aria-label={`Edit ${b.title}`}>
                            Edit
                          </Link>
                          {(b.review_status === "draft" || b.review_status === "rejected") && (
                            <button className={rowBtnPrimary} disabled={busy} onClick={() => sendForReview(b)}>
                              Send for review
                            </button>
                          )}
                          {b.review_status === "approved" && (
                            <button className={rowBtn} disabled={busy} onClick={() => setLive(b, !b.is_published)}>
                              {b.is_published ? "Hide from store" : "Put on sale"}
                            </button>
                          )}
                        </RowActions>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableShell>
        </div>
        <CardFooter>
          <Pagination count={count} page={page} onPageChange={setPage} />
        </CardFooter>
      </div>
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
