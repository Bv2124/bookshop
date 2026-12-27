"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { listBooks, listCategories, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { track } from "@/lib/analytics";
import { priceLabel } from "@/lib/format";
import {
  activeFilterCount,
  categoryRows,
  FORMATS,
  hasAnyFilter,
  parseStoreFilters,
  PRICES,
  STORE_ORDERINGS,
  storeApiOpts,
  storeQuery,
  type StoreFilters,
} from "@/lib/filters";
import type { Book, Category, Paginated } from "@/lib/types";
import SearchBar from "@/components/SearchBar";
import ChipGroup from "@/components/ChipGroup";
import Pagination from "@/components/Pagination";
import CardPeek from "@/components/sample/CardPeek";
import BookCover, { thumbOf } from "@/components/BookCover";
import { BookGridSkeleton } from "@/components/Skeletons";
import RatingStars from "@/components/RatingStars";
import Container from "@/components/Container";
import { Badge, btnSecondary, card, LoadError, muted } from "@/components/ui";

/** Server-rendered first page: only trusted while the URL still asks for it. */
export interface InitialStore {
  path: string;
  books: Paginated<Book>;
  categories?: Category[];
}

const FORMAT_LABEL = { pdf: "📖 PDF", audio: "🎧 Audio", video: "🎬 Video" } as const;
const PRICE_LABEL = { free: "Free", paid: "Paid" } as const;

function StoreInner({ initial }: { initial?: InitialStore }) {
  // All state lives in the URL (not component state): shareable, and Back from a
  // book (or from a filter change) restores exactly the list the reader came from.
  const params = useSearchParams();
  const filters = parseStoreFilters(params);
  const { q: search, ordering, page } = filters;
  const [panelOpen, setPanelOpen] = useState(false);
  // Bumped by "Clear filters" so the (uncontrolled) search box empties too.
  const [searchKey, setSearchKey] = useState(0);

  const opts = storeApiOpts(filters);
  const path = paths.books(opts);
  // The cache is keyed by the exact query, so a slow answer for an earlier search can
  // never replace the current one, and the previous list stays on screen (dimmed)
  // while the next one loads.
  const live = useApiData(path, () => listBooks(opts), { keepPrevious: true });
  const seeded = initial && initial.path === path ? initial.books : undefined;
  const data = live.data ?? seeded;
  const { error, stale, reload } = live;
  const loading = live.loading && !seeded;
  const books = data?.results ?? [];
  const count = data?.count ?? 0;

  const cats = useApiData(paths.categories(), listCategories);
  // Empty categories are clutter ("Thriller (0)"): hide them, except the one the URL
  // currently points at, so a shared link still shows which chip is selected.
  const categories = (cats.data ?? initial?.categories ?? []).filter(
    (c) => c.book_count > 0 || c.slug === filters.category
  );
  const catRows = categoryRows(categories, filters.category);

  /** Merge changes into the URL. Typing a search replaces the entry (no history
   *  spam); chips, sort and paging push one, so Back undoes them. */
  const navigate = useCallback(
    (next: Partial<StoreFilters>, mode: "push" | "replace" = "push") => {
      const merged: StoreFilters = { ...filters, page: 1, ...next };
      const url = `/books${storeQuery(merged)}`;
      // history API (synced with useSearchParams by Next): no server round trip.
      if (mode === "push") window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [params]
  );

  // Search analytics: once the results for a typed query are on screen (after the
  // search box's own debounce), once per distinct query.
  const lastTracked = useRef("");
  useEffect(() => {
    if (!search || live.loading || stale || !data) return;
    if (lastTracked.current === search) return;
    lastTracked.current = search;
    track("search", { q: search.slice(0, 60), results: data.count });
  }, [search, live.loading, stale, data]);

  const nFilters = activeFilterCount(filters);
  const clearAll = () => {
    setSearchKey((k) => k + 1);
    navigate({ q: "", category: "", format: "", price: "", ordering: "title" });
  };

  return (
    <Container className="space-y-5">
      {/* Title, search, sort and filters share one panel, so the controls read as
          part of the page instead of floating loose above the grid. */}
      <div className={`${card} anim-fade-up space-y-4 p-4 sm:p-5`}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Store</h1>
        {!loading && !error && (
          <p className={`text-sm ${muted}`} aria-live="polite">
            {count === 0 ? "No books" : `${count} ${count === 1 ? "book" : "books"}`}
            {hasAnyFilter(filters) ? " found" : ""}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SearchBar
          key={searchKey}
          initial={search}
          placeholder="Search by title or author…"
          label="Search books"
          onSearch={(v) => navigate({ q: v }, "replace")}
        />
        <select
          aria-label="Sort books"
          className="rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-700 dark:text-zinc-300 shadow-sm outline-none focus:border-zinc-900 dark:focus:border-zinc-400"
          value={ordering}
          onChange={(e) => navigate({ ordering: e.target.value })}
        >
          {STORE_ORDERINGS.map((o) => (
            <option key={o.value} value={o.value}>
              Sort: {o.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={`${btnSecondary} sm:hidden`}
          aria-expanded={panelOpen}
          aria-controls="store-filters"
          onClick={() => setPanelOpen((o) => !o)}
        >
          Filters{nFilters > 0 ? ` (${nFilters})` : ""}
        </button>
      </div>

      {/* Collapsible on phones; always open from `sm` up. */}
      <div
        id="store-filters"
        className={`${panelOpen ? "block" : "hidden"} space-y-3 border-t border-zinc-100 pt-4 sm:block dark:border-zinc-800`}
      >
        {categories.length > 0 && (
          <>
            <ChipGroup
              label="Category"
              value={catRows.root}
              options={[
                { value: "", label: "All" },
                ...catRows.top.map((c) => ({ value: c.slug, label: `${c.name} (${c.book_count})` })),
              ]}
              onChange={(v) => navigate({ category: v })}
            />
            {catRows.subs.length > 0 && (
              <ChipGroup
                label="Sub-category"
                value={filters.category}
                options={[
                  { value: catRows.root, label: "All" },
                  ...catRows.subs.map((c) => ({ value: c.slug, label: `${c.name} (${c.book_count})` })),
                ]}
                onChange={(v) => navigate({ category: v })}
              />
            )}
          </>
        )}
        <ChipGroup
          label="Format"
          value={filters.format}
          options={[
            { value: "", label: "Any" },
            ...FORMATS.map((f) => ({ value: f, label: FORMAT_LABEL[f] })),
          ]}
          onChange={(v) => navigate({ format: v })}
        />
        <ChipGroup
          label="Price"
          value={filters.price}
          options={[{ value: "", label: "All" }, ...PRICES.map((p) => ({ value: p, label: PRICE_LABEL[p] }))]}
          onChange={(v) => navigate({ price: v })}
        />
        {hasAnyFilter(filters) && (
          <button
            type="button"
            onClick={clearAll}
            className="text-sm font-medium text-zinc-700 underline underline-offset-2 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white"
          >
            Clear filters
          </button>
        )}
      </div>
      </div>

      {error && !data ? (
        <LoadError message="Couldn't load books. Please try again." onRetry={reload} />
      ) : loading ? (
        <BookGridSkeleton />
      ) : books.length === 0 ? (
        <div className={`${card} anim-fade-up space-y-3 p-10 text-center`}>
          <p className="text-zinc-700 dark:text-zinc-300">
            {search ? <>No books match “{search}”{nFilters ? " with these filters" : ""}.</> : nFilters ? <>No books match these filters.</> : <>No books available yet.</>}
          </p>
          {hasAnyFilter(filters) && (
            <>
              <p className={`text-sm ${muted}`}>Try a shorter search, or remove a filter.</p>
              <button type="button" className={btnSecondary} onClick={clearAll}>
                Clear all filters
              </button>
            </>
          )}
          {categories.length > 0 && (
            <p className={`pt-1 text-sm ${muted}`}>
              Or browse:{" "}
              {catRows.top.slice(0, 4).map((c, i) => (
                <span key={c.id}>
                  {i > 0 && " · "}
                  <Link
                    href={`/books?category=${encodeURIComponent(c.slug)}`}
                    className="font-medium text-zinc-800 underline underline-offset-2 dark:text-zinc-200"
                  >
                    {c.name}
                  </Link>
                </span>
              ))}
            </p>
          )}
        </div>
      ) : (
        <div
          className={`grid grid-cols-2 gap-4 transition-opacity sm:grid-cols-3 lg:grid-cols-4 ${
            stale ? "opacity-60" : ""
          }`}
          aria-busy={stale}
        >
          {books.map((book, i) => (
            <div
              key={book.id}
              className={`relative flex ${i < 12 ? "anim-fade-up" : ""}`}
              style={i < 12 ? { animationDelay: `${80 + i * 40}ms` } : undefined}
            >
            <Link
              href={`/books/${book.id}`}
              className={`${card} group flex flex-1 flex-col overflow-hidden transition duration-300 hover:-translate-y-0.5 hover:shadow-md`}
            >
              <BookCover
                src={thumbOf(book)}
                title={book.title}
                className="aspect-[3/4] w-full"
                priority={i < 4}
              />
              <div className="flex flex-1 flex-col p-3">
                <h2 className="line-clamp-2 font-medium text-zinc-900 dark:text-zinc-100">
                  {book.title}
                </h2>
                <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">{book.author_name}</p>
                <div className="mt-1 flex items-center gap-1.5">
                  <RatingStars value={book.average_rating} size="sm" />
                  {(book.review_count ?? 0) > 0 && (
                    <span className={`text-xs ${muted}`}>({book.review_count})</span>
                  )}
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
            <CardPeek book={book} />
            </div>
          ))}
        </div>
      )}

      {!loading && !(error && !data) && (
        <Pagination count={count} page={page} onPageChange={(p) => navigate({ page: p })} />
      )}
    </Container>
  );
}

export default function StoreClient({ initial }: { initial?: InitialStore }) {
  // useSearchParams requires a Suspense boundary during static rendering.
  return (
    <Suspense
      fallback={
        <Container>
          <BookGridSkeleton />
        </Container>
      }
    >
      <StoreInner initial={initial} />
    </Suspense>
  );
}
