"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import Link from "next/link";
import { deleteBook, listBooks, updateBook } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import type { Book } from "@/lib/types";
import { formatPrice } from "@/lib/format";
import { youtubeThumb } from "@/lib/youtube";
import BookCover from "@/components/BookCover";
import Pagination from "@/components/Pagination";
import { PageHeader } from "@/components/PageKit";
import { Alert, Badge, btnPrimary, card, input, PageLoader } from "@/components/ui";

function MediaTags({ book }: { book: Book }) {
  return (
    <div className="flex flex-wrap gap-1">
      {book.has_pdf && <Badge tone="zinc">PDF</Badge>}
      {book.has_audio && <Badge tone="zinc">Audio</Badge>}
      {book.has_video && <Badge tone="zinc">Video</Badge>}
      {!book.has_pdf && !book.has_audio && !book.has_video && (
        <span className="text-xs text-zinc-500 dark:text-zinc-400">— none —</span>
      )}
    </div>
  );
}

export default function AdminBooksPage() {
  const [books, setBooks] = useState<Book[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const latestRequest = useRef(0);

  const load = useCallback(() => {
    const request = ++latestRequest.current;
    setLoading(true);
    listBooks({ page, search, ordering: "title" })
      .then((res) => {
        if (request !== latestRequest.current) return; // a newer search is in flight
        setBooks(res.results);
        setCount(res.count);
        setError(null);
      })
      .catch(() => {
        if (request === latestRequest.current) setError("Couldn't load books.");
      })
      .finally(() => {
        if (request === latestRequest.current) setLoading(false);
      });
  }, [page, search]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  async function togglePublished(book: Book) {
    const next = !book.is_published;
    const setFlag = (value: boolean) =>
      setBooks((prev) => prev.map((b) => (b.id === book.id ? { ...b, is_published: value } : b)));
    // Optimistic: flip the badge now, put it back if the server refuses.
    setBusyId(book.id);
    setError(null);
    setFlag(next);
    try {
      const saved = await updateBook(book.id, { is_published: next });
      setBooks((prev) => prev.map((b) => (b.id === book.id ? saved : b)));
    } catch (err) {
      setFlag(book.is_published);
      setError(friendlyError(err, "Couldn't update that book."));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(book: Book) {
    if (!window.confirm(`Delete “${book.title}”? This can't be undone.`)) return;
    setBusyId(book.id);
    setError(null);
    try {
      await deleteBook(book.id);
      load();
    } catch (err) {
      // A 409 explains why (e.g. "3 reader(s) own this book — unpublish it
      // instead of deleting."), so show the server's text.
      setError(err instanceof Error && err.message ? err.message : "Couldn't delete that book.");
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        className="!mb-2"
        title="Books"
        subtitle={`${count} in the catalogue`}
        actions={<Link href="/admin/books/new" className={btnPrimary}>➕ Add books</Link>}
      />

      {error && <Alert>{error}</Alert>}

      {/* One card holds the search bar and the table so they read as a single block.
          overflow-x-auto (not hidden) so the Actions column stays reachable on a phone. */}
      <div
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up overflow-hidden transition-shadow duration-300 hover:shadow-md`}
      >
        <div className="border-b border-zinc-100 p-4 dark:border-zinc-800">
          <input
            className={`${input} max-w-sm`}
            placeholder="Search by title or author…"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
          />
        </div>
        <div className="overflow-x-auto">
        {loading ? (
          <PageLoader />
        ) : books.length === 0 ? (
          <p className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">No books found.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-zinc-100 dark:border-zinc-800 text-left text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Book</th>
                <th className="px-4 py-3 font-medium">Price</th>
                <th className="px-4 py-3 font-medium">Media</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {books.map((book) => {
                const thumb = book.cover_thumb ?? book.cover_image ?? youtubeThumb(book.video_url);
                return (
                  <tr key={book.id} className="transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <BookCover src={thumb} title={book.title}
                          className="h-9 w-7 shrink-0 overflow-hidden rounded" />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-zinc-900 dark:text-zinc-100">{book.title}</p>
                          <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{book.author_name}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-zinc-700 dark:text-zinc-300">{formatPrice(book.price)}</td>
                    <td className="px-4 py-3"><MediaTags book={book} /></td>
                    <td className="px-4 py-3">
                      {book.is_published ? (
                        <Badge tone="green">Published</Badge>
                      ) : (
                        <Badge tone="red">Draft</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2 text-xs">
                        <Link
                          href={`/books/${book.id}`}
                          target="_blank"
                          className="font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100"
                          title="Open the public page"
                        >
                          View
                        </Link>
                        <span className="text-zinc-300">·</span>
                        <Link
                          href={`/admin/books/${book.id}/edit`}
                          className="font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100"
                        >
                          Edit
                        </Link>
                        <span className="text-zinc-300">·</span>
                        <button
                          type="button"
                          disabled={busyId === book.id}
                          onClick={() => togglePublished(book)}
                          className="font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 disabled:opacity-50"
                        >
                          {book.is_published ? "Unpublish" : "Publish"}
                        </button>
                        <span className="text-zinc-300">·</span>
                        <button
                          type="button"
                          disabled={busyId === book.id}
                          onClick={() => remove(book)}
                          className="font-medium text-red-600 hover:text-red-500 disabled:opacity-50"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        </div>
      </div>

      <Pagination count={count} page={page} onPageChange={setPage} />
    </div>
  );
}
