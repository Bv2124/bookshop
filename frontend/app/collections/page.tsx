"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { listCollections } from "@/lib/api";
import type { Collection } from "@/lib/types";
import Container from "@/components/Container";
import CollectionCard from "@/components/CollectionCard";
import Pagination from "@/components/Pagination";
import SearchBar from "@/components/SearchBar";
import { Alert, Spinner } from "@/components/ui";

/** Positive integer from the query string, else 1. */
function pageParam(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

function CollectionsInner() {
  // Page and search live in the URL so Back from a collection restores them.
  const params = useSearchParams();
  const router = useRouter();
  const page = pageParam(params.get("page"));
  const search = params.get("q") ?? "";

  // Responses are tagged with their query: "loading" = the latest result is
  // for a different query, and a stale response can't overwrite a newer one.
  const key = `${page}|${search}`;
  const [result, setResult] = useState<{
    key: string;
    collections: Collection[];
    count: number;
    error: string | null;
  } | null>(null);
  const loading = result?.key !== key;
  const collections = result?.collections ?? [];
  const count = result?.count ?? 0;
  const error = loading ? null : result.error;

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
      router.replace(query ? `/collections?${query}` : "/collections", { scroll: false });
    },
    [params, router]
  );

  useEffect(() => {
    let cancelled = false;
    listCollections({ page, search })
      .then((res) => {
        if (!cancelled) setResult({ key, collections: res.results, count: res.count, error: null });
      })
      .catch(() => {
        if (!cancelled)
          setResult({ key, collections: [], count: 0, error: "Couldn't load collections." });
      });
    return () => {
      cancelled = true;
    };
  }, [key, page, search]);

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

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}

      {loading ? (
        <div className="flex justify-center py-20 text-zinc-400"><Spinner /></div>
      ) : collections.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 py-20 text-center">
          <p className="text-zinc-500 dark:text-zinc-400">
            {search ? <>No collections match “{search}”.</> : <>No collections yet.</>}
          </p>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {collections.map((c) => (
            <CollectionCard key={c.id} collection={c} />
          ))}
        </div>
      )}

      <div className="mt-6">
        <Pagination count={count} page={page} onPageChange={(p) => setQuery({ page: p })} />
      </div>
    </Container>
  );
}

export default function CollectionsPage() {
  // useSearchParams requires a Suspense boundary during static rendering.
  return (
    <Suspense
      fallback={
        <Container>
          <div className="flex justify-center py-20 text-zinc-400"><Spinner /></div>
        </Container>
      }
    >
      <CollectionsInner />
    </Suspense>
  );
}
