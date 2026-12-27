"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import Link from "next/link";
import { deleteBook, listBooks, updateBook } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import type { Book } from "@/lib/types";
import { formatPrice } from "@/lib/format";
import { toast } from "@/lib/toast";
import { youtubeThumb } from "@/lib/youtube";
import BookCover from "@/components/BookCover";
import Pagination from "@/components/Pagination";
import { PageHeader } from "@/components/PageKit";
import { BookStatusBadge } from "@/components/publisher/StatusBadge";
import { IconExternal, IconPlus } from "@/components/admin/icons";
import {
  CardFooter,
  FilterPills,
  orderingParam,
  RowActions,
  rowBtn,
  rowBtnDanger,
  SearchInput,
  SortHeader,
  TableShell,
  type SortState,
} from "@/components/admin/TableKit";
import { Alert, Badge, btnPrimary, card } from "@/components/ui";

type Format = "" | "pdf" | "audio" | "video";
const FORMATS: { value: Format; label: string }[] = [
  { value: "", label: "All" },
  { value: "pdf", label: "PDF" },
  { value: "audio", label: "Audio" },
  { value: "video", label: "Video" },
];

type Status = "" | "published" | "draft";
const STATUSES: { value: Status; label: string }[] = [
  { value: "", label: "All" },
  { value: "published", label: "Live" },
  { value: "draft", label: "Draft" },
];

function MediaTags({ book }: { book: Book }) {
  return (
    <div className="flex flex-wrap gap-1">
      {book.has_pdf && <Badge tone="zinc">PDF</Badge>}
      {book.has_audio && <Badge tone="zinc">Audio</Badge>}
      {book.has_video && <Badge tone="zinc">Video</Badge>}
      {!book.has_pdf && !book.has_audio && !book.has_video && (
        <Badge tone="amber">No content</Badge>
      )}
    </div>
  );
}

export default function AdminBooksPage() {
  const [books, setBooks] = useState<Book[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [format, setFormat] = useState<Format>("");
  const [status, setStatus] = useState<Status>("");
  const [sort, setSort] = useState<SortState>({ field: "title", dir: "asc" });
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const latestRequest = useRef(0);

  const load = useCallback(() => {
    const request = ++latestRequest.current;
    setLoading(true);
    listBooks({ page, search, ordering: orderingParam(sort), format: format || undefined, status: status || undefined })
      .then((res) => {
        if (request !== latestRequest.current) return; // a newer search is in flight
        setBooks(res.results);
        setCount(res.count);
        setError(null);
        setLoaded(true);
      })
      .catch(() => {
        if (request === latestRequest.current) setError("Couldn't load books.");
      })
      .finally(() => {
        if (request === latestRequest.current) setLoading(false);
      });
  }, [page, search, sort, format, status]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  async function setPublished(book: Book, next: boolean, quiet = false) {
    const setFlag = (value: boolean) =>
      setBooks((prev) => prev.map((b) => (b.id === book.id ? { ...b, is_published: value } : b)));
    // Optimistic: flip the badge now, put it back if the server refuses.
    setBusyId(book.id);
    setError(null);
    setFlag(next);
    try {
      const saved = await updateBook(book.id, { is_published: next });
      setBooks((prev) => prev.map((b) => (b.id === book.id ? saved : b)));
      if (!quiet) {
        toast(next ? `“${book.title}” is live.` : `“${book.title}” is now a draft.`, {
          tone: "success",
          action: { label: "Undo", onClick: () => void setPublished(saved, !next, true) },
        });
      }
    } catch (err) {
      setFlag(!next);
      setError(friendlyError(err, "Couldn't update that book."));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(book: Book) {
    if (!window.confirm(`Delete “${book.title}”? This can't be undone.\n\nUnpublish it instead if readers own it.`)) return;
    setBusyId(book.id);
    setError(null);
    try {
      await deleteBook(book.id);
      toast(`“${book.title}” deleted.`);
      load();
    } catch (err) {
      // A 409 explains why (e.g. "3 reader(s) own this book — unpublish it
      // instead of deleting."), so show the server's text.
      setError(err instanceof Error && err.message ? err.message : "Couldn't delete that book.");
    } finally {
      setBusyId(null);
    }
  }

  const onSort = (s: SortState) => {
    setPage(1);
    setSort(s);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        className="!mb-2"
        title="Books"
        subtitle={`${count} in the catalogue`}
        actions={
          <Link href="/admin/books/new" className={btnPrimary}>
            <IconPlus /> Add books
          </Link>
        }
      />

      {error && <Alert>{error}</Alert>}

      {/* One card holds the filters, the table and the pager so they read as one block.
          overflow-x-auto (not hidden) so the Actions column stays reachable on a phone. */}
      <div style={{ animationDelay: "60ms" }} className={`${card} anim-fade-up overflow-hidden`}>
        <div className="flex flex-wrap items-center gap-3 border-b border-zinc-100 p-4 dark:border-zinc-800">
          <SearchInput
            label="Search books"
            placeholder="Search by title or author…"
            value={search}
            onChange={(v) => {
              setPage(1);
              setSearch(v);
            }}
          />
          <FilterPills
            label="Filter by status"
            options={STATUSES}
            value={status}
            onChange={(v) => {
              setPage(1);
              setStatus(v);
            }}
          />
          <FilterPills
            label="Filter by format"
            options={FORMATS}
            value={format}
            onChange={(v) => {
              setPage(1);
              setFormat(v);
            }}
          />
        </div>
        <div className="overflow-x-auto">
          <TableShell
            loading={loading}
            initial={!loaded && loading}
            empty={
              books.length === 0 ? (
                <p className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
                  No books found.{" "}
                  {(search || format || status) && (
                    <button type="button" className="font-medium underline" onClick={() => { setSearch(""); setFormat(""); setStatus(""); }}>
                      Clear filters
                    </button>
                  )}
                </p>
              ) : undefined
            }
          >
            <table className="w-full text-sm">
              <thead className="border-b border-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <tr>
                  <SortHeader label="Book" field="title" sort={sort} onSort={onSort} />
                  <SortHeader label="Price" field="price" sort={sort} onSort={onSort} />
                  <th scope="col" className="px-4 py-2 font-medium">Media</th>
                  <th scope="col" className="px-4 py-2 font-medium">Status</th>
                  <SortHeader label="Published" field="published" sort={sort} onSort={onSort} />
                  <th scope="col" className="px-4 py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {books.map((book) => {
                  const thumb = book.cover_thumb ?? book.cover_image ?? youtubeThumb(book.video_url);
                  const busy = busyId === book.id;
                  return (
                    <tr key={book.id} className="transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <BookCover src={thumb} title={book.title}
                            className="h-9 w-7 shrink-0 overflow-hidden rounded" />
                          <div className="min-w-0">
                            <Link href={`/admin/books/${book.id}/edit`}
                              className="block truncate font-medium text-zinc-900 hover:underline dark:text-zinc-100">
                              {book.title}
                            </Link>
                            <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{book.author_name}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-zinc-700 dark:text-zinc-300">{formatPrice(book.price)}</td>
                      <td className="px-4 py-3"><MediaTags book={book} /></td>
                      <td className="px-4 py-3"><BookStatusBadge published={book.is_published} /></td>
                      <td className="whitespace-nowrap px-4 py-3 text-zinc-600 dark:text-zinc-400">
                        {book.published ? new Date(book.published).toLocaleDateString() : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <RowActions
                          danger={
                            <button type="button" disabled={busy} onClick={() => remove(book)} className={rowBtnDanger}
                              aria-label={`Delete ${book.title}`}>
                              Delete
                            </button>
                          }
                        >
                          <Link href={`/books/${book.id}`} target="_blank" className={rowBtn}
                            aria-label={`View ${book.title} in the store (opens in a new tab)`}>
                            View <IconExternal className="h-3 w-3" />
                          </Link>
                          <Link href={`/admin/books/${book.id}/edit`} className={rowBtn} aria-label={`Edit ${book.title}`}>
                            Edit
                          </Link>
                          <button type="button" disabled={busy} onClick={() => setPublished(book, !book.is_published)}
                            className={rowBtn}>
                            {book.is_published ? "Unpublish" : "Publish"}
                          </button>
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
