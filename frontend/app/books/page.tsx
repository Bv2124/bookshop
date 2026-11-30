"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { listBooks } from "@/lib/api";
import type { Book } from "@/lib/types";
import { priceLabel } from "@/lib/format";
import SearchBar from "@/components/SearchBar";
import Pagination from "@/components/Pagination";
import BookCover from "@/components/BookCover";
import RatingStars from "@/components/RatingStars";
import Container from "@/components/Container";
import { Alert, Badge, card, Spinner } from "@/components/ui";

const ORDERINGS = [
  { value: "title", label: "Title (A→Z)" },
  { value: "-published", label: "Newest" },
  { value: "-avg_rating", label: "Top rated" },
  { value: "price", label: "Price (low→high)" },
  { value: "-price", label: "Price (high→low)" },
];
const DEFAULT_ORDERING = "title";

/** Positive integer from the query string, else 1. */
function pageParam(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

function StoreInner() {
  // Page/search/sort live in the URL (not component state) so Back from a
  // book restores exactly the list the reader came from.
  const params = useSearchParams();
  const router = useRouter();
  const page = pageParam(params.get("page"));
  const search = params.get("q") ?? "";
  const rawOrdering = params.get("ordering");
  const ordering = ORDERINGS.some((o) => o.value === rawOrdering)
    ? (rawOrdering as string)
    : DEFAULT_ORDERING;

  // Each response is tagged with the query it answers, so "loading" is simply
  // "the latest result is for a different query" and a slow, stale response
  // can't overwrite a newer one.
  const key = `${page}|${search}|${ordering}`;
  const [result, setResult] = useState<{
    key: string;
    books: Book[];
    count: number;
    error: string | null;
  } | null>(null);
  const loading = result?.key !== key;
  const books = result?.books ?? [];
  const count = result?.count ?? 0;
  const error = loading ? null : result.error;

  /** Merge changes into the query string; defaults are left out. */
  const setQuery = useCallback(
    (next: { page?: number; q?: string; ordering?: string }) => {
      const qs = new URLSearchParams(params.toString());
      for (const [name, value] of Object.entries(next)) {
        const isDefault =
          value === undefined ||
          value === "" ||
          (name === "page" && value === 1) ||
          (name === "ordering" && value === DEFAULT_ORDERING);
        if (isDefault) qs.delete(name);
        else qs.set(name, String(value));
      }
      const query = qs.toString();
      router.replace(query ? `/books?${query}` : "/books", { scroll: false });
    },
    [params, router]
  );

  useEffect(() => {
    let cancelled = false;
    listBooks({ page, search, ordering })
      .then((data) => {
        if (!cancelled) setResult({ key, books: data.results, count: data.count, error: null });
      })
      .catch((err) => {
        if (!cancelled) setResult({ key, books: [], count: 0, error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [key, page, search, ordering]);

  return (
    <Container className="space-y-5">
      <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Store</h1>

      <div className="flex flex-wrap items-center gap-3">
        <SearchBar
          initial={search}
          placeholder="Search by title or author…"
          label="Search books"
          onSearch={(v) => setQuery({ q: v, page: 1 })}
        />
        <select
          aria-label="Sort books"
          className="rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-700 dark:text-zinc-300 shadow-sm outline-none focus:border-zinc-900 dark:focus:border-zinc-400"
          value={ordering}
          onChange={(e) => setQuery({ ordering: e.target.value, page: 1 })}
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
                    {book.has_pdf && <span title="PDF available" role="img" aria-label="PDF available">📖</span>}
                    {book.has_audio && <span title="Audiobook available" role="img" aria-label="Audiobook available">🎧</span>}
                    {book.has_video && <span title="Video available" role="img" aria-label="Video available">🎬</span>}
                  </span>
                </div>
                <div className="mt-auto flex items-center justify-between pt-2">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">{priceLabel(book.price)}</span>
                  {book.is_owned ? (
                    <Badge tone="green">Owned</Badge>
                  ) : (
                    !book.in_stock && <Badge>Unavailable</Badge>
                  )}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      {!loading && (
        <Pagination count={count} page={page} onPageChange={(p) => setQuery({ page: p })} />
      )}
    </Container>
  );
}

export default function StorePage() {
  // useSearchParams requires a Suspense boundary during static rendering.
  return (
    <Suspense
      fallback={
        <Container>
          <div className="flex items-center gap-2 py-12 text-zinc-500 dark:text-zinc-400">
            <Spinner /> Loading books…
          </div>
        </Container>
      }
    >
      <StoreInner />
    </Suspense>
  );
}
