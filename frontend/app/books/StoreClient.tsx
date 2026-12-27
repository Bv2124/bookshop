"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { listBooks, listCategories, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { track } from "@/lib/analytics";
import {
  activeFilterCount,
  categoryRows,
  DEFAULT_ORDERING,
  FORMATS,
  hasAnyFilter,
  parseStoreFilters,
  PRICES,
  STORE_ORDERINGS,
  storeApiOpts,
  storeQuery,
  toggleFormat,
  type StoreFilters,
} from "@/lib/filters";
import { rememberStoreUrl } from "@/lib/storeReturn";
import type { Book, Category, Paginated } from "@/lib/types";
import SearchBar from "@/components/SearchBar";
import ChipGroup from "@/components/ChipGroup";
import Pagination, { scrollToResults } from "@/components/Pagination";
import BookCard from "@/components/BookCard";
import { FormatIcon, FORMAT_MEDIUM, Icon, UI_ICON } from "@/components/FormatIcon";
import { BookGridSkeleton } from "@/components/Skeletons";
import Container from "@/components/Container";
import { btnCta, btnLink, btnSecondary, card, LoadError, muted } from "@/components/ui";

/** Server-rendered first page: only trusted while the URL still asks for it. */
export interface InitialStore {
  path: string;
  books: Paginated<Book>;
  categories?: Category[];
}

const FORMAT_NAME = { pdf: "PDF", audio: "Audio", video: "Video" } as const;
const PRICE_LABEL = { free: "Free", paid: "Paid" } as const;
/** Top-level category chips shown before "More" (Hick's law). */
const MAX_CATEGORY_CHIPS = 8;
const RESULTS_ID = "store-results";

function StoreInner({ initial }: { initial?: InitialStore }) {
  // All state lives in the URL (not component state): shareable, and Back from a
  // book (or from a filter change) restores exactly the list the reader came from.
  const params = useSearchParams();
  const filters = parseStoreFilters(params);
  const { q: search, ordering, page } = filters;
  const [panelOpen, setPanelOpen] = useState(false);
  // Bumped by "Clear filters" so the (uncontrolled) search box empties too.
  const [searchKey, setSearchKey] = useState(0);
  // Cards fade in on the first paint only; replaying it on every filter or page
  // change just delays the answer (Doherty threshold).
  const [animateCards, setAnimateCards] = useState(true);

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

  // "← Back to store" on a book page returns to this exact list.
  const query = storeQuery(filters);
  useEffect(() => {
    rememberStoreUrl(`/books${query}`);
  }, [query]);

  /** Merge changes into the URL. Typing a search replaces the entry (no history
   *  spam); chips, sort and paging push one, so Back undoes them. */
  const navigate = useCallback(
    (next: Partial<StoreFilters>, mode: "push" | "replace" = "push") => {
      setAnimateCards(false);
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
  const anyFilter = hasAnyFilter(filters);
  const clearAll = () => {
    setSearchKey((k) => k + 1);
    navigate({ q: "", category: "", format: [], price: "", ordering: DEFAULT_ORDERING });
  };

  // What is narrowing the list right now, each removable on its own (recognition
  // over recall: phones otherwise only see "Filters (2)").
  const categoryName = categories.find((c) => c.slug === filters.category)?.name ?? filters.category;
  const pills: { key: string; label: string; clear: () => void }[] = [
    ...(search
      ? [{ key: "q", label: `“${search}”`, clear: () => { setSearchKey((k) => k + 1); navigate({ q: "" }); } }]
      : []),
    ...(filters.category ? [{ key: "category", label: categoryName, clear: () => navigate({ category: "" }) }] : []),
    // One pill per selected format, each removing only itself.
    ...filters.format.map((f) => ({
      key: `format-${f}`,
      label: FORMAT_NAME[f],
      clear: () => navigate({ format: toggleFormat(filters.format, f) }),
    })),
    ...(filters.price ? [{ key: "price", label: PRICE_LABEL[filters.price], clear: () => navigate({ price: "" }) }] : []),
  ];

  const countText = count === 0 ? "No books" : `${count} ${count === 1 ? "book" : "books"}`;

  return (
    <Container className="space-y-5">
      {/* Title, search, sort and filters share one panel, so the controls read as
          part of the page instead of floating loose above the grid. */}
      <div className={`${card} anim-fade-up space-y-4 p-4 sm:p-5`}>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Store</h1>
          {!loading && !error && (
            <p className={`flex items-center gap-1 text-sm ${muted}`}>
              <span aria-live="polite">
                {countText}
                {anyFilter ? " found" : ""}
              </span>
              {anyFilter && (
                <>
                  <span aria-hidden="true">·</span>
                  <button type="button" onClick={clearAll} className={`${btnLink} !px-1`}>
                    Clear filters
                  </button>
                </>
              )}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <SearchBar
            key={searchKey}
            initial={search}
            placeholder="Search by title or author…"
            label="Search books"
            busy={stale}
            onSearch={(v) => navigate({ q: v }, "replace")}
          />
          <select
            aria-label="Sort books"
            className="min-h-11 rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-700 shadow-sm outline-none focus:border-zinc-900 sm:min-h-9 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:focus:border-zinc-400"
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

        {/* Active filters as dismissible pills, visible even when the panel is closed. */}
        {pills.length > 0 && (
          <ul className="flex flex-wrap items-center gap-2" aria-label="Active filters">
            {pills.map((p) => (
              <li key={p.key}>
                <button
                  type="button"
                  onClick={p.clear}
                  aria-label={`Remove filter ${p.label}`}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-violet-100 py-1 pl-3.5 pr-2.5 text-sm font-medium text-violet-800 hover:bg-violet-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:bg-violet-950/60 dark:text-violet-200 dark:hover:bg-violet-900/60"
                >
                  {p.label}
                  <Icon d={UI_ICON.x} className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}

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
                max={MAX_CATEGORY_CHIPS}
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
                  max={MAX_CATEGORY_CHIPS}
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
            multiple
            value={filters.format}
            options={[
              { value: "", label: "Any" },
              ...FORMATS.map((f) => ({
                value: f,
                label: (
                  <>
                    <FormatIcon medium={FORMAT_MEDIUM[f]} className="h-4 w-4" />
                    {FORMAT_NAME[f]}
                  </>
                ),
              })),
            ]}
            onChange={(v) => navigate({ format: v })}
          />
          <ChipGroup
            label="Price"
            value={filters.price}
            options={[{ value: "", label: "All" }, ...PRICES.map((p) => ({ value: p, label: PRICE_LABEL[p] }))]}
            onChange={(v) => navigate({ price: v })}
          />
          {/* Phones: the open panel hides the grid, so say what the filters found and
              offer one tap back to the results. */}
          {panelOpen && (
            <button
              type="button"
              className={`${btnCta} w-full sm:hidden`}
              onClick={() => {
                setPanelOpen(false);
                scrollToResults(RESULTS_ID);
              }}
            >
              {loading || stale ? "Show books" : count === 0 ? "No books match" : `Show ${countText.toLowerCase()}`}
            </button>
          )}
        </div>
      </div>

      <div id={RESULTS_ID} className="scroll-mt-24">
        {error && !data ? (
          <LoadError message="Couldn't load books. Please try again." onRetry={reload} />
        ) : loading ? (
          <BookGridSkeleton />
        ) : books.length === 0 ? (
          <div className={`${card} anim-fade-up space-y-3 p-10 text-center`}>
            <p className="text-zinc-700 dark:text-zinc-300">
              {search ? <>No books match “{search}”{nFilters ? " with these filters" : ""}.</> : nFilters ? <>No books match these filters.</> : <>No books available yet.</>}
            </p>
            {search && data?.did_you_mean && (
              // Postel's law: forgive typos ("pyhton") with a one-tap correction.
              <p className="text-zinc-700 dark:text-zinc-300">
                Did you mean{" "}
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center font-semibold text-violet-700 underline underline-offset-4 hover:text-violet-600 dark:text-violet-300 sm:min-h-0"
                  onClick={() => {
                    setSearchKey((k) => k + 1);
                    navigate({ q: data.did_you_mean ?? "" });
                  }}
                >
                  {data.did_you_mean}
                </button>
                ?
              </p>
            )}
            {anyFilter && (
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
                className={`flex ${animateCards && i < 12 ? "anim-fade-up" : ""}`}
                // At most ~150 ms of stagger in total.
                style={animateCards && i < 12 ? { animationDelay: `${i * 12}ms` } : undefined}
              >
                <BookCard book={book} priority={i < 4} headingLevel="h2" />
              </div>
            ))}
          </div>
        )}
      </div>

      {!loading && !(error && !data) && (
        <Pagination
          count={count}
          page={page}
          scrollTargetId={RESULTS_ID}
          onPageChange={(p) => navigate({ page: p })}
        />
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
