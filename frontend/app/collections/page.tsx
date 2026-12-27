"use client";

import { Suspense, useCallback, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { listCollections, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import Container from "@/components/Container";
import CollectionCard from "@/components/CollectionCard";
import Pagination from "@/components/Pagination";
import SearchBar from "@/components/SearchBar";
import { CollectionGridSkeleton } from "@/components/Skeletons";
import { btnSecondary, card, LoadError, muted } from "@/components/ui";

/** Positive integer from the query string, else 1. */
function pageParam(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

function CollectionsInner() {
  // Page and search live in the URL so Back from a collection restores them.
  const params = useSearchParams();
  const page = pageParam(params.get("page"));
  const search = params.get("q") ?? "";

  // Cached per query (latest answer wins); the previous list stays visible,
  // dimmed, while the next page / search loads.
  const { data, error, loading, stale, reload } = useApiData(
    paths.collections({ page, search }),
    () => listCollections({ page, search }),
    { keepPrevious: true }
  );
  const collections = data?.results ?? [];
  const count = data?.count ?? 0;
  // Bumped by "Clear search" so the (uncontrolled) search box empties too.
  const [searchKey, setSearchKey] = useState(0);
  // Cards fade in on the first paint only, not on every search or page change.
  const [animate, setAnimate] = useState(true);

  /** Merge changes into the query string; defaults are left out. Paging pushes a
   *  history entry (Back returns to the previous page, like the store); typing a
   *  search replaces it. */
  const setQuery = useCallback(
    (next: { page?: number; q?: string }, mode: "push" | "replace" = "push") => {
      setAnimate(false);
      const qs = new URLSearchParams(params.toString());
      for (const [name, value] of Object.entries(next)) {
        if (value === undefined || value === "" || (name === "page" && value === 1)) {
          qs.delete(name);
        } else {
          qs.set(name, String(value));
        }
      }
      const query = qs.toString();
      const url = query ? `/collections?${query}` : "/collections";
      if (mode === "push") window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    },
    [params]
  );

  return (
    <Container>
      {/* Title and search share one panel instead of floating above the grid. */}
      <div className={`${card} anim-fade-up mb-6 space-y-4 p-5 sm:p-6`}>
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Collections</h1>
          <p className="mt-1 text-zinc-500 dark:text-zinc-400">
            Curated reading paths — like “1 Year MBA” or “Software Engineer in a Week”.
            Buy a whole collection once, or pick up books individually.
          </p>
        </div>
        <SearchBar
          key={searchKey}
          initial={search}
          placeholder="Search collections…"
          label="Search collections"
          busy={stale}
          onSearch={(v) => setQuery({ q: v, page: 1 }, "replace")}
        />
      </div>

      {error ? (
        <LoadError message="Couldn't load collections." onRetry={reload} />
      ) : loading ? (
        <CollectionGridSkeleton />
      ) : collections.length === 0 ? (
        <div className={`${card} anim-fade-up space-y-3 px-6 py-16 text-center`}>
          <p className="text-zinc-700 dark:text-zinc-300">
            {search ? <>No collections match “{search}”.</> : <>No collections yet.</>}
          </p>
          {search ? (
            <>
              <p className={`text-sm ${muted}`}>Try a shorter search.</p>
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
            </>
          ) : (
            <Link href="/books" className={btnSecondary}>
              Browse all books
            </Link>
          )}
        </div>
      ) : (
        <div
          className={`grid gap-5 transition-opacity sm:grid-cols-2 lg:grid-cols-3 ${stale ? "opacity-60" : ""}`}
          aria-busy={stale}
        >
          {collections.map((c, i) => (
            <div
              key={c.id}
              className={animate && i < 12 ? "anim-fade-up" : undefined}
              style={animate && i < 12 ? { animationDelay: `${i * 12}ms` } : undefined}
            >
              <CollectionCard collection={c} />
            </div>
          ))}
        </div>
      )}

      {!loading && !error && (
        <div className="mt-6">
          <Pagination count={count} page={page} onPageChange={(p) => setQuery({ page: p })} />
        </div>
      )}
    </Container>
  );
}

export default function CollectionsPage() {
  // useSearchParams requires a Suspense boundary during static rendering.
  return (
    <Suspense
      fallback={
        <Container>
          <CollectionGridSkeleton />
        </Container>
      }
    >
      <CollectionsInner />
    </Suspense>
  );
}
