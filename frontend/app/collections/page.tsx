"use client";

import { useCallback, useEffect, useState } from "react";
import { listCollections } from "@/lib/api";
import type { Collection } from "@/lib/types";
import Container from "@/components/Container";
import CollectionCard from "@/components/CollectionCard";
import Pagination from "@/components/Pagination";
import { Alert, input, Spinner } from "@/components/ui";

export default function CollectionsPage() {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    listCollections({ page, search })
      .then((res) => {
        setCollections(res.results);
        setCount(res.count);
        setError(null);
      })
      .catch(() => setError("Couldn't load collections."))
      .finally(() => setLoading(false));
  }, [page, search]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  return (
    <Container>
      <div className="mb-6">
        <h1 className="text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">Collections</h1>
        <p className="mt-1 text-zinc-500 dark:text-zinc-400">
          Curated reading paths — like “1 Year MBA” or “Software Engineer in a Week”.
          Buy a whole collection once, or pick up books individually.
        </p>
      </div>

      <input
        className={`${input} mb-6 max-w-sm`}
        placeholder="Search collections…"
        value={search}
        onChange={(e) => {
          setPage(1);
          setSearch(e.target.value);
        }}
      />

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}

      {loading ? (
        <div className="flex justify-center py-20 text-zinc-400"><Spinner /></div>
      ) : collections.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 py-20 text-center">
          <p className="text-zinc-500 dark:text-zinc-400">No collections yet.</p>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {collections.map((c) => (
            <CollectionCard key={c.id} collection={c} />
          ))}
        </div>
      )}

      <div className="mt-6">
        <Pagination count={count} page={page} onPageChange={setPage} />
      </div>
    </Container>
  );
}
