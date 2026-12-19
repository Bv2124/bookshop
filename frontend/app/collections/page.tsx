"use client";

import { Suspense, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { listCollections, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import Container from "@/components/Container";
import CollectionCard from "@/components/CollectionCard";
import Pagination from "@/components/Pagination";
import SearchBar from "@/components/SearchBar";
import { CollectionGridSkeleton } from "@/components/Skeletons";
import { LoadError } from "@/components/ui";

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

  /** Merge changes into the query string; defaults are left out. */
  const setQuery = useCallback(
    (next: { page?: number; q?: string }) => {
      const qs = new URLSearchParams(params.toString());
      for (const [name, value] of Object.entries(next)) {
        if (value === undefined || value === "" || (name === "page" && value === 1)) {
          qs.delete(name);
        } else {
          qs.set(name, String(value));
        }
      }
      const query = qs.toString();
      window.history.replaceState(null, "", query ? `/collections?${query}` : "/collections");
    },
    [params]
  );

  return (
    <Container>
      <div className="mb-6">
        <h1 className="text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">Collections</h1>
        <p className="mt-1 text-zinc-500 dark:text-zinc-400">
          Curated reading paths — like “1 Year MBA” or “Software Engineer in a Week”.
          Buy a whole collection once, or pick up books individually.
        </p>
      </div>

      <div className="mb-6">
        <SearchBar
          initial={search}
          placeholder="Search collections…"
          label="Search collections"
          onSearch={(v) => setQuery({ q: v, page: 1 })}
        />
      </div>

      {error ? (
        <LoadError message="Couldn't load collections." onRetry={reload} />
      ) : loading ? (
        <CollectionGridSkeleton />
      ) : collections.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 py-20 text-center">
          <p className="text-zinc-500 dark:text-zinc-400">
            {search ? <>No collections match “{search}”.</> : <>No collections yet.</>}
          </p>
        </div>
      ) : (
        <div
          className={`grid gap-5 transition-opacity sm:grid-cols-2 lg:grid-cols-3 ${stale ? "opacity-60" : ""}`}
          aria-busy={stale}
        >
          {collections.map((c) => (
            <CollectionCard key={c.id} collection={c} />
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
