"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { listBooks } from "@/lib/api";
import type { Book } from "@/lib/types";
import { formatPrice } from "@/lib/format";
import SearchBar from "@/components/SearchBar";
import Pagination from "@/components/Pagination";
import BookCover from "@/components/BookCover";
import RatingStars from "@/components/RatingStars";
import Container from "@/components/Container";
import { Alert, Badge, card, Spinner } from "@/components/ui";

const ORDERINGS = [
  { value: "title", label: "Title (A→Z)" },
  { value: "-published", label: "Newest" },
  { value: "price", label: "Price (low→high)" },
  { value: "-price", label: "Price (high→low)" },
];

export default function StorePage() {
  const [books, setBooks] = useState<Book[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [ordering, setOrdering] = useState("title");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    listBooks({ page, search, ordering })
      .then((data) => {
        setBooks(data.results);
        setCount(data.count);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [page, search, ordering]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <Container className="space-y-5">
      <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Store</h1>

      <div className="flex flex-wrap items-center gap-3">
        <SearchBar
          placeholder="Search by title or author…"
          onSearch={(v) => {
            setPage(1);
            setSearch(v);
          }}
        />
        <select
          className="rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-700 dark:text-zinc-300 shadow-sm outline-none focus:border-zinc-900"
          value={ordering}
          onChange={(e) => {
            setPage(1);
            setOrdering(e.target.value);
          }}
        >
          {ORDERINGS.map((o) => (
            <option key={o.value} value={o.value}>
              Sort: {o.label}
            </option>
          ))}
        </select>
      </div>

      {error && <Alert>{error}</Alert>}

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-zinc-500 dark:text-zinc-400">
          <Spinner /> Loading books…
        </div>
      ) : books.length === 0 ? (
        <div className={`${card} p-10 text-center text-zinc-500 dark:text-zinc-400`}>
          {search ? <>No books match “{search}”.</> : <>No books available yet.</>}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {books.map((book) => (
            <Link
              key={book.id}
              href={`/books/${book.id}`}
              className={`${card} group flex flex-col overflow-hidden transition-shadow hover:shadow-md`}
            >
              <BookCover
                src={book.cover_image}
                title={book.title}
                className="aspect-[3/4] w-full"
              />
              <div className="flex flex-1 flex-col p-3">
                <h2 className="line-clamp-2 font-medium text-zinc-900 dark:text-zinc-100">
                  {book.title}
                </h2>
                <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">{book.author_name}</p>
                <div className="mt-1 flex items-center gap-1.5">
                  <RatingStars value={book.average_rating} size="sm" />
                  <span className="flex gap-1">
                    {book.has_pdf && <span title="PDF available">📖</span>}
                    {book.has_audio && <span title="Audiobook available">🎧</span>}
                    {book.has_video && <span title="Video available">🎬</span>}
                  </span>
                </div>
                <div className="mt-auto flex items-center justify-between pt-2">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">{formatPrice(book.price)}</span>
                  {book.is_owned && <Badge tone="green">Owned</Badge>}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      {!loading && <Pagination count={count} page={page} onPageChange={setPage} />}
    </Container>
  );
}
