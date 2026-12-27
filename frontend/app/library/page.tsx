"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ApiError, getLibrary, getMyCertificates, getMyCollections, paths } from "@/lib/api";
import {
  filterOfflineItems,
  FORMATS,
  libraryApiOpts,
  libraryQuery,
  LIBRARY_ORDERINGS,
  LIBRARY_STATUSES,
  parseLibraryFilters,
  type LibraryFilters,
} from "@/lib/filters";
import { hasProgress, MEDIA, mediaOf, resumeMedium, type Medium } from "@/lib/resume";
import { libraryStatus, progressDetail, type LibraryStatus } from "@/lib/progressDetail";
import type { LibraryEntry, MyCertificate } from "@/lib/types";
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

/** Row entrance stagger, capped so a long page doesn't keep animating in. */
const STAGGER_ROWS = 5;
const stagger = (i: number, base = 60) =>
  i < STAGGER_ROWS
    ? { className: "anim-fade-up", style: { animationDelay: `${base + i * 40}ms` } }
    : { className: "", style: undefined };

const STATUS_LABEL: Record<LibraryStatus, string> = {
  in_progress: "In progress",
  not_started: "Not started",
  finished: "Finished",
};

/** Empty state per reading state, when that state is the only filter. */
const STATUS_EMPTY: Record<LibraryStatus, { title: string; hint: string }> = {
  in_progress: { title: "Nothing in progress right now.", hint: "Open any book to pick it up here." },
  not_started: { title: "You've started every book you own.", hint: "Find something new in the store." },
  finished: { title: "No finished books yet.", hint: "Books you complete will show up here." },
};

/** The 3 most recently opened unfinished books, as one-tap resume cards. */
function ContinueStrip({ entries }: { entries: LibraryEntry[] }) {
  const items = entries
    .filter((e) => libraryStatus(e) === "in_progress" && e.last_opened_at)
    .sort((a, b) => (b.last_opened_at ?? "").localeCompare(a.last_opened_at ?? ""))
    .slice(0, 3);
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="continue-heading" className="anim-fade-up space-y-2">
      <h2 id="continue-heading" className="text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        Continue
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((e) => {
          const m = resumeMedium(e);
          if (!m) return null;
          return (
            <Link
              key={e.book.id}
              href={`${MEDIA[m].href}/${e.book.id}`}
              {...ticketPrefetchProps(e.book.id, MEDIA[m].kind)}
              className={`${card} group flex items-center gap-3 p-3 transition hover:-translate-y-0.5 hover:shadow-md`}
            >
              <BookCover src={thumbOf(e.book)} title={e.book.title} className="h-16 w-12 shrink-0 rounded" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">{e.book.title}</span>
                <span className={`block truncate text-xs ${muted}`}>
                  {MEDIA[m].resume} · {progressDetail(m, e.book, e.progress)}
                </span>
                <span className="mt-1.5 block">
                  <ProgressBar percent={e.progress?.percent ?? 0} label={`Progress in ${e.book.title}`} />
                </span>
              </span>
              <span className="text-zinc-400 transition-transform group-hover:translate-x-0.5" aria-hidden="true">→</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

/** Certificates earned, so they can be found again after the quiz. */
function CertificatesStrip() {
  const [certs, setCerts] = useState<MyCertificate[]>([]);
  useEffect(() => {
    let cancelled = false;
    getMyCertificates()
      .then((c) => !cancelled && setCerts(c))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  if (certs.length === 0) return null;
  return (
    <details className={`${card} anim-fade-up p-4`}>
      <summary className="cursor-pointer text-sm font-semibold text-zinc-900 dark:text-zinc-100">
        <span aria-hidden="true">🎓</span> Your certificates ({certs.length})
      </summary>
      <ul className="mt-3 flex flex-wrap gap-2">
        {certs.map((c) => (
          <li key={c.code}>
            <Link
              href={`/certificates/${encodeURIComponent(c.code)}`}
              className="inline-flex min-h-10 items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-3.5 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-900/40"
            >
              {c.book_title} · {Math.round(c.score)}%
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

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
            className={`${card} flex gap-4 p-4 ${stagger(i).className}`}
            style={stagger(i).style}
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
  const filtered = Boolean(filters.q || filters.kind || filters.status);
  // The device-only list (no connection, nothing cached) has no progress to filter on.
  const showOffline = !online || (offlineMode && entries.length === 0);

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
      {/* Reading state is filtered on the server, so counts and pages are exact. The
          offline manifest has no progress, so the row is hidden there. */}
      {!showOffline && (
        <ChipGroup
          label="Progress"
          value={filters.status}
          options={[
            { value: "", label: "All" },
            ...LIBRARY_STATUSES.map((k) => ({ value: k, label: STATUS_LABEL[k] })),
          ]}
          onChange={(v) => navigate({ status: v })}
        />
      )}
    </div>
  );

  // Everything below sits under the same search / sort / type controls.
  const withControls = (body: React.ReactNode) => (
    <div className="space-y-4">
      {controls}
      {body}
    </div>
  );

  if (showOffline)
    return withControls(<OfflineLibrary filters={filters} />);
  if (loading) return withControls(<RowsSkeleton count={3} rowClassName="h-40" />);
  if (error)
    return withControls(
      <LoadError
        message={friendlyError(error, "Couldn't load your library. Please try again.")}
        onRetry={reload}
      />
    );
  const onlyStatus = Boolean(filters.status && !filters.q && !filters.kind);
  if (entries.length === 0)
    return withControls(
      onlyStatus && filters.status ? (
        <div className={`${card} anim-fade-up p-10 text-center`}>
          <p className="text-zinc-700 dark:text-zinc-300">{STATUS_EMPTY[filters.status].title}</p>
          <p className={`mt-1 text-sm ${muted}`}>{STATUS_EMPTY[filters.status].hint}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button type="button" className={btnSecondary} onClick={() => navigate({ status: "" })}>
              Show all books
            </button>
            {filters.status === "not_started" && (
              <Link href="/books" className={btnPrimary}>Browse the store</Link>
            )}
          </div>
        </div>
      ) : filtered ? (
        <div className={`${card} anim-fade-up p-10 text-center`}>
          <p className="text-zinc-700 dark:text-zinc-300">
            No{filters.status ? ` ${STATUS_LABEL[filters.status].toLowerCase()}` : ""} books match
            {filters.q ? <> “{filters.q}”</> : null}
            {filters.kind ? ` in ${filters.kind === "pdf" ? "PDF" : filters.kind}` : ""}.
          </p>
          <button
            type="button"
            className={`${btnSecondary} mt-4`}
            onClick={() => {
              setSearchKey((k) => k + 1);
              navigate({ q: "", kind: "", status: "" });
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

  const showContinue = filters.page === 1 && !filtered;
  const total = data?.count ?? entries.length;

  return (
    <div className="space-y-4">
      {showContinue && <ContinueStrip entries={entries} />}
      {controls}
      <div className={`space-y-4 transition-opacity ${stale ? "opacity-60" : ""}`} aria-busy={stale}>
      {filtered && (
        <p className={`text-sm ${muted}`} aria-live="polite">
          {total} {filters.status ? `${STATUS_LABEL[filters.status].toLowerCase()} ` : ""}
          {total === 1 ? "book" : "books"}
        </p>
      )}
      {entries.map((entry, i) => {
        const { book, progress, source } = entry;
        const pct = progress?.percent ?? 0;
        const media = mediaOf(book);
        // The format they were last in gets the primary button (last_medium),
        // so someone who was listening isn't told to "Continue reading".
        const primary = resumeMedium(entry);
        const rowStatus = libraryStatus(entry);
        // One line of where they are in each started format.
        const positions = media.filter((m) => hasProgress(m, progress)).map((m) => progressDetail(m, book, progress));
        return (
          <div
            key={book.id}
            className={`${card} flex gap-4 p-4 transition-shadow duration-300 hover:shadow-md ${stagger(i).className}`}
            style={stagger(i).style}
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
                {rowStatus === "finished" && <Badge tone="violet">Finished ✓</Badge>}
                {source === "free" && <Badge tone="green">Free</Badge>}
                {records.some((r) => r.bookId === book.id) && <Badge tone="blue">Available offline</Badge>}
              </div>
              <p className={`text-sm ${muted}`}>{book.author_name}</p>
              {source === "collection" && (
                <p className={`mt-0.5 text-xs ${muted}`}>In a collection you own</p>
              )}
              <div className="mt-3 max-w-sm">
                <ProgressBar percent={pct} label={`Progress in ${book.title}`} />
                {positions.length > 0 ? (
                  <p className={`mt-1 text-xs ${muted}`}>{positions.join(" · ")}</p>
                ) : rowStatus === "not_started" ? (
                  <p className={`mt-1 text-xs ${muted}`}>Not started</p>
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
          className={stagger(i, 0).className || undefined}
          style={stagger(i, 0).style}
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
        <CertificatesStrip />
        {/* useSearchParams (the list filters live in the URL) needs a Suspense boundary. */}
        <Suspense fallback={<RowsSkeleton count={3} rowClassName="h-40" />}>
          <LibraryTabs />
        </Suspense>
      </Container>
    </ProtectedRoute>
  );
}
