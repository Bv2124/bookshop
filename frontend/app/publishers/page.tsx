"use client";

import { Suspense, useCallback, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { listPublishers, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import Container from "@/components/Container";
import PublisherLogo from "@/components/publisher/PublisherLogo";
import Pagination from "@/components/Pagination";
import SearchBar from "@/components/SearchBar";
import { RowsSkeleton } from "@/components/Skeletons";
import { btnLink, btnSecondary, card, LoadError, muted } from "@/components/ui";

function pageParam(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

function PublishersInner() {
  const params = useSearchParams();
  const page = pageParam(params.get("page"));
  const search = params.get("q") ?? "";

  const { data, error, loading, stale, reload } = useApiData(
    paths.publishers({ page, search }),
    () => listPublishers({ page, search }),
    { keepPrevious: true }
  );
  const items = data?.results ?? [];
  const count = data?.count ?? 0;
  const [searchKey, setSearchKey] = useState(0);
  // Cards fade in on the first paint only, not on every search or page change.
  const [animate, setAnimate] = useState(true);

  /** Paging pushes a history entry (Back works like the store); typing replaces it. */
  const setQuery = useCallback(
    (next: { page?: number; q?: string }, mode: "push" | "replace" = "push") => {
      setAnimate(false);
      const qs = new URLSearchParams(params.toString());
      for (const [name, value] of Object.entries(next)) {
        if (value === undefined || value === "" || (name === "page" && value === 1)) qs.delete(name);
        else qs.set(name, String(value));
      }
      const query = qs.toString();
      const url = query ? `/publishers?${query}` : "/publishers";
      if (mode === "push") window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    },
    [params]
  );

  return (
    <Container>
      {/* Title, search and the seller link share one panel, like Store and Collections. */}
      <div className={`${card} anim-fade-up mb-6 space-y-4 p-5 sm:p-6`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Publishers</h1>
            <p className="mt-1 text-zinc-500 dark:text-zinc-400">
              Independent publishers and authors selling their books on Vaasi.
            </p>
          </div>
          <Link href="/publisher/apply" className={`${btnLink} group`}>
            Sell on Vaasi{" "}
            <span className="inline-block transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true">→</span>
          </Link>
        </div>
        <SearchBar
          key={searchKey}
          initial={search}
          placeholder="Search publishers…"
          label="Search publishers"
          busy={stale}
          onSearch={(v) => setQuery({ q: v, page: 1 }, "replace")}
        />
      </div>

      {error ? (
        <LoadError message="Couldn't load publishers." onRetry={reload} />
      ) : loading ? (
        <RowsSkeleton count={6} rowClassName="h-24" />
      ) : items.length === 0 ? (
        <div className={`${card} anim-fade-up space-y-3 px-6 py-16 text-center`}>
          <p className="text-zinc-700 dark:text-zinc-300">
            {search ? <>No publishers match “{search}”.</> : <>No publishers yet.</>}
          </p>
          {search ? (
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                setSearchKey((k) => k + 1);
                setQuery({ q: "", page: 1 });
              }}
            >
              Clear search
            </button>
          ) : (
            <>
              <p className={`text-sm ${muted}`}>Publish your own books and reach readers here.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Link href="/books" className={btnSecondary}>
                  Browse the store
                </Link>
                <Link href="/publisher/apply" className={btnSecondary}>
                  Sell on Vaasi
                </Link>
              </div>
            </>
          )}
        </div>
      ) : (
        <ul
          className={`grid gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-3 ${stale ? "opacity-60" : ""}`}
          aria-busy={stale}
        >
          {items.map((p, n) => (
            <li
              key={p.id}
              className={animate && n < 12 ? "anim-fade-up" : undefined}
              style={animate && n < 12 ? { animationDelay: `${n * 12}ms` } : undefined}
            >
              <Link
                href={`/publishers/${p.slug}`}
                className={`${card} group flex h-full items-start gap-4 p-4 transition duration-300 hover:-translate-y-0.5 hover:shadow-md`}
              >
                <PublisherLogo
                  src={p.logo}
                  name={p.display_name}
                  className="h-14 w-14 shrink-0 rounded-lg text-xl transition-transform duration-300 group-hover:scale-105"
                />
                <div className="min-w-0">
                  <p className="truncate font-semibold text-zinc-900 dark:text-zinc-100">{p.display_name}</p>
                  <p className={`text-xs ${muted}`}>{p.book_count} {p.book_count === 1 ? "book" : "books"}</p>
                  {p.bio && <p className="mt-1 line-clamp-2 text-sm text-zinc-600 dark:text-zinc-400">{p.bio}</p>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {!loading && !error && (
        <div className="mt-4">
          <Pagination count={count} page={page} onPageChange={(p) => setQuery({ page: p })} />
        </div>
      )}
    </Container>
  );
}

export default function PublishersPage() {
  return (
    <Suspense fallback={<Container><RowsSkeleton count={6} rowClassName="h-24" /></Container>}>
      <PublishersInner />
    </Suspense>
  );
}
