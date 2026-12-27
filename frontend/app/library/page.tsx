"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ApiError, getLibrary, getMyCollections, paths } from "@/lib/api";
import {
  filterOfflineItems,
  FORMATS,
  libraryApiOpts,
  libraryQuery,
  LIBRARY_ORDERINGS,
  parseLibraryFilters,
  type LibraryFilters,
} from "@/lib/filters";
import { hasProgress, MEDIA, mediaOf, type Medium } from "@/lib/resume";
import { ticketPrefetchProps } from "@/lib/mediaTicket";
import { useOnline } from "@/lib/network";
import { useOfflineState } from "@/lib/useOffline";
import { getStoredManifest } from "@/lib/offline";
import type { OfflineManifest } from "@/lib/offlineLogic";
import { useApiData } from "@/lib/useApiData";
import { friendlyError } from "@/lib/errors";
import ProtectedRoute from "@/components/ProtectedRoute";
import BookCover, { thumbOf } from "@/components/BookCover";
import Pagination from "@/components/Pagination";
import SearchBar from "@/components/SearchBar";
import ChipGroup from "@/components/ChipGroup";
import { CollectionGridSkeleton, RowsSkeleton } from "@/components/Skeletons";
import CollectionCard from "@/components/CollectionCard";
import ProgressBar from "@/components/ProgressBar";
import Container from "@/components/Container";
import { Badge, btnPrimary, btnSecondary, card, LoadError, muted } from "@/components/ui";

type Tab = "books" | "collections";

/**
 * No connection and nothing cached: list what the offline manifest says the user
 * owns, and let only the books saved on this device open.
 */
function OfflineLibrary({ filters }: { filters: LibraryFilters }) {
  const { records } = useOfflineState();
  const [manifest, setManifest] = useState<OfflineManifest | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    getStoredManifest().then((m) => {
      if (!cancelled) setManifest(m);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (manifest === undefined) return <RowsSkeleton count={3} rowClassName="h-40" />;
  const all = manifest?.items ?? [];
  // No backend call offline: search / kind / sort run on the saved manifest.
  const items = filterOfflineItems(all, filters);
  if (all.length === 0) {
    return (
      <div className={`${card} anim-fade-up p-10 text-center`}>
        <p className="text-zinc-700 dark:text-zinc-300">Your library needs internet the first time.</p>
        <p className={`mt-1 text-sm ${muted}`}>Reconnect to load it, then save books for offline from their page.</p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className={`text-sm ${muted}`}>
        You&apos;re offline. Books saved on this device open; the rest need internet.
      </p>
      {items.length === 0 && (
        <div className={`${card} p-8 text-center text-sm ${muted}`}>No saved books match your search.</div>
      )}
      {items.map((item, i) => {
        const saved = records.filter((r) => r.bookId === item.book_id);
        return (
          <div
            key={item.book_id}
            className={`${card} flex gap-4 p-4 ${i < 12 ? "anim-fade-up" : ""}`}
            style={i < 12 ? { animationDelay: `${60 + i * 40}ms` } : undefined}
          >
            <BookCover src={item.cover_thumb ?? null} title={item.title} className="h-32 w-24 shrink-0 rounded-md" />
            <div className="flex min-w-0 flex-1 flex-col">
              <p className="font-semibold text-zinc-900 dark:text-zinc-100">{item.title}</p>
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
                {saved.length === 0 && <Badge>Needs internet</Badge>}
                {saved.map((r) => {
                  const m = (Object.keys(MEDIA) as Medium[]).find((k) => MEDIA[k].kind === r.kind)!;
                  return (
                    <Link key={r.kind} href={`${MEDIA[m].href}/${r.bookId}`} className={btnPrimary}>
                      <span aria-hidden>{MEDIA[m].icon}</span> {MEDIA[m].start}
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function BooksTab() {
  const online = useOnline();
  const { records } = useOfflineState();
  const params = useSearchParams();
  const filters = parseLibraryFilters(params);
  const [searchKey, setSearchKey] = useState(0);
  // Offline there is nothing to ask the server: the saved manifest is filtered locally.
  const path = online ? paths.library(libraryApiOpts(filters)) : null;
  const { data, error, loading, stale, reload } = useApiData(
    path,
    () => getLibrary(libraryApiOpts(filters)),
    { keepPrevious: true }
  );
  const entries = data?.results ?? [];
  const offlineMode = !online || (error instanceof ApiError && error.status === 0);
  const filtered = Boolean(filters.q || filters.kind);

  const navigate = useCallback(
    (next: Partial<LibraryFilters>, mode: "push" | "replace" = "push") => {
      const url = `/library${libraryQuery({ ...filters, page: 1, ...next })}`;
      if (mode === "push") window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [params]
  );

  const controls = (
    <div className={`${card} anim-fade-up space-y-3 p-4`}>
      <div className="flex flex-wrap items-center gap-3">
        <SearchBar
          key={searchKey}
          initial={filters.q}
          placeholder="Search your library…"
          label="Search your library"
          onSearch={(v) => navigate({ q: v }, "replace")}
        />
        <select
          aria-label="Sort library"
          className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-700 shadow-sm outline-none focus:border-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:focus:border-zinc-400"
          value={filters.ordering}
          onChange={(e) => navigate({ ordering: e.target.value })}
        >
          {LIBRARY_ORDERINGS.map((o) => (
            <option key={o.value} value={o.value}>
              Sort: {o.label}
            </option>
          ))}
        </select>
      </div>
      <ChipGroup
        label="Type"
        value={filters.kind}
        options={[
          { value: "", label: "All" },
          ...FORMATS.map((k) => ({ value: k, label: { pdf: "📖 PDF", audio: "🎧 Audio", video: "🎬 Video" }[k] })),
        ]}
        onChange={(v) => navigate({ kind: v })}
      />
    </div>
  );

  // Everything below sits under the same search / sort / type controls.
  const withControls = (body: React.ReactNode) => (
    <div className="space-y-4">
      {controls}
      {body}
    </div>
  );

  if (!online || (offlineMode && entries.length === 0))
    return withControls(<OfflineLibrary filters={filters} />);
  if (loading) return withControls(<RowsSkeleton count={3} rowClassName="h-40" />);
  if (error)
    return withControls(
      <LoadError
        message={friendlyError(error, "Couldn't load your library. Please try again.")}
        onRetry={reload}
      />
    );
  if (entries.length === 0)
    return withControls(
      filtered ? (
        <div className={`${card} anim-fade-up p-10 text-center`}>
          <p className="text-zinc-700 dark:text-zinc-300">
            No books match{filters.q ? <> “{filters.q}”</> : null}
            {filters.kind ? ` in ${filters.kind === "pdf" ? "PDF" : filters.kind}` : ""}.
          </p>
          <button
            type="button"
            className={`${btnSecondary} mt-4`}
            onClick={() => {
              setSearchKey((k) => k + 1);
              navigate({ q: "", kind: "" });
            }}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className={`${card} anim-fade-up p-10 text-center`}>
          <p className="text-zinc-500 dark:text-zinc-400">You don&apos;t own any books yet.</p>
          <Link href="/books" className={`${btnPrimary} mt-4`}>Browse the store</Link>
        </div>
      )
    );

  return (
    <div className="space-y-4">
      {controls}
      <div className={`space-y-4 transition-opacity ${stale ? "opacity-60" : ""}`} aria-busy={stale}>
      {entries.map(({ book, progress, source }, i) => {
        const pct = progress?.percent ?? 0;
        const media = mediaOf(book);
        // The medium with progress gets the primary button; otherwise the first one.
        const primary = media.find((m) => hasProgress(m, progress)) ?? media[0] ?? null;
        return (
          <div
            key={book.id}
            className={`${card} flex gap-4 p-4 transition-shadow duration-300 hover:shadow-md ${i < 12 ? "anim-fade-up" : ""}`}
            style={i < 12 ? { animationDelay: `${60 + i * 40}ms` } : undefined}
          >
            <Link href={`/books/${book.id}`} className="shrink-0">
              <BookCover
                src={thumbOf(book)}
                title={book.title}
                className="h-32 w-24 rounded-md"
                priority={i < 3}
              />
            </Link>
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/books/${book.id}`} className="font-semibold text-zinc-900 dark:text-zinc-100 hover:underline">
                  {book.title}
                </Link>
                {source === "free" && <Badge tone="green">Free</Badge>}
                {records.some((r) => r.bookId === book.id) && <Badge tone="green">Available offline</Badge>}
              </div>
              <p className={`text-sm ${muted}`}>{book.author_name}</p>
              {source === "collection" && (
                <p className={`mt-0.5 text-xs ${muted}`}>In a collection you own</p>
              )}
              <div className="mt-3 max-w-sm">
                <ProgressBar percent={pct} label={`Progress in ${book.title}`} />
                {book.has_pdf && progress && progress.last_page > 1 ? (
                  <p className={`mt-1 text-xs ${muted}`}>Last on page {progress.last_page}</p>
                ) : null}
              </div>
              <div className="mt-auto flex flex-wrap gap-2 pt-3">
                {media.map((m) => {
                  const info = MEDIA[m];
                  const isPrimary = m === primary;
                  // Offline, only media saved on this device can open.
                  if (!online && !records.some((r) => r.bookId === book.id && r.kind === info.kind)) {
                    return (
                      <span key={m} className={`${btnSecondary} cursor-not-allowed opacity-60`} aria-disabled="true">
                        <span aria-hidden>{info.icon}</span> Needs internet
                      </span>
                    );
                  }
                  return (
                    <Link
                      key={m}
                      href={`${info.href}/${book.id}`}
                      className={isPrimary ? btnPrimary : btnSecondary}
                      {...ticketPrefetchProps(book.id, info.kind)}
                    >
                      <span aria-hidden>{info.icon}</span>{" "}
                      {hasProgress(m, progress) ? info.resume : info.start}
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
      </div>
      <Pagination count={data?.count ?? 0} page={filters.page} onPageChange={(p) => navigate({ page: p })} />
    </div>
  );
}

function CollectionsTab() {
  const { data, error, loading, reload } = useApiData(paths.myCollections(), getMyCollections);
  const collections = data ?? [];

  if (loading) return <CollectionGridSkeleton count={3} />;
  if (error)
    return (
      <LoadError
        message={friendlyError(error, "Couldn't load your collections. Please try again.")}
        onRetry={reload}
      />
    );
  if (collections.length === 0)
    return (
      <div className={`${card} anim-fade-up p-10 text-center`}>
        <p className="text-zinc-500 dark:text-zinc-400">You haven&apos;t bought any collections yet.</p>
        <Link href="/collections" className={`${btnPrimary} mt-4`}>Browse collections</Link>
      </div>
    );

  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {collections.map((c, i) => (
        <div
          key={c.id}
          className={i < 12 ? "anim-fade-up" : undefined}
          style={i < 12 ? { animationDelay: `${i * 40}ms` } : undefined}
        >
          <CollectionCard collection={c} />
        </div>
      ))}
    </div>
  );
}

function LibraryTabs() {
  const [tab, setTab] = useState<Tab>("books");
  const tabs: { key: Tab; label: string }[] = [
    { key: "books", label: "📚 Books" },
    { key: "collections", label: "🗂️ Collections" },
  ];
  return (
    <>
      <div
        role="tablist"
        aria-label="Library sections"
        className="anim-fade-up inline-flex rounded-lg border border-zinc-200 bg-white p-1 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
      >
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`library-tab-${t.key}`}
            aria-controls="library-panel"
            onClick={() => setTab(t.key)}
            aria-selected={tab === t.key}
            tabIndex={tab === t.key ? 0 : -1}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault();
                setTab(tab === "books" ? "collections" : "books");
              }
            }}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${
              tab === t.key ? "bg-zinc-100 text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100" : "text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="mt-4" role="tabpanel" id="library-panel" aria-labelledby={`library-tab-${tab}`}>
        {tab === "books" ? <BooksTab /> : <CollectionsTab />}
      </div>
    </>
  );
}

export default function LibraryPage() {
  return (
    <ProtectedRoute>
      <Container className="space-y-5">
        <div className="anim-fade-up flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">My Library</h1>
          <Link href="/offline" className="text-sm text-zinc-500 underline underline-offset-2 dark:text-zinc-400">
            Offline library
          </Link>
        </div>
        {/* useSearchParams (the list filters live in the URL) needs a Suspense boundary. */}
        <Suspense fallback={<RowsSkeleton count={3} rowClassName="h-40" />}>
          <LibraryTabs />
        </Suspense>
      </Container>
    </ProtectedRoute>
  );
}
