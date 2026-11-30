"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { deleteCollection, listCollections } from "@/lib/api";
import type { Collection } from "@/lib/types";
import { formatPrice } from "@/lib/format";
import Pagination from "@/components/Pagination";
import { Alert, Badge, btnPrimary, card, input, Spinner } from "@/components/ui";

export default function AdminCollectionsPage() {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busySlug, setBusySlug] = useState<string | null>(null);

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

  async function remove(c: Collection) {
    if (!window.confirm(`Delete collection “${c.title}”? Books are not deleted.`)) return;
    setBusySlug(c.slug);
    setError(null);
    try {
      await deleteCollection(c.slug);
      load();
    } catch (err) {
      // A 409 says how many readers bought it and to unpublish instead.
      setError(err instanceof Error && err.message ? err.message : "Couldn't delete that collection.");
      setBusySlug(null);
    }
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Collections</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">{count} total</p>
        </div>
        <Link href="/admin/collections/new" className={btnPrimary}>🗂️ New collection</Link>
      </div>

      <input
        className={`${input} mb-4 max-w-sm`}
        placeholder="Search collections…"
        value={search}
        onChange={(e) => {
          setPage(1);
          setSearch(e.target.value);
        }}
      />

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}

      <div className={`${card} overflow-x-auto`}>
        {loading ? (
          <div className="flex justify-center py-16 text-zinc-400"><Spinner /></div>
        ) : collections.length === 0 ? (
          <p className="py-16 text-center text-sm text-zinc-400">No collections yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-left text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Collection</th>
                <th className="px-4 py-3 font-medium">Books</th>
                <th className="px-4 py-3 font-medium">Access</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {collections.map((c) => (
                <tr key={c.id} className="hover:bg-zinc-50/60 dark:hover:bg-zinc-800/40">
                  <td className="px-4 py-3">
                    <p className="font-medium text-zinc-900 dark:text-zinc-100">{c.title}</p>
                    <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{c.tagline || c.slug}</p>
                  </td>
                  <td className="px-4 py-3 text-zinc-700 dark:text-zinc-300">{c.book_count}</td>
                  <td className="px-4 py-3">
                    {c.is_open ? (
                      <Badge tone="green">Free</Badge>
                    ) : Number(c.price) > 0 ? (
                      <Badge tone="zinc">{formatPrice(c.price)} bundle</Badge>
                    ) : (
                      <Badge tone="zinc">Individual</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {c.is_published ? <Badge tone="green">Published</Badge> : <Badge tone="red">Draft</Badge>}
                      {c.is_featured && <Badge tone="zinc">★ Featured</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2 text-xs">
                      <Link href={`/collections/${c.slug}`} target="_blank"
                        className="font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100" title="Open public page">
                        View
                      </Link>
                      <span className="text-zinc-300">·</span>
                      <Link href={`/admin/collections/${c.slug}/edit`}
                        className="font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100">
                        Edit
                      </Link>
                      <span className="text-zinc-300">·</span>
                      <button type="button" disabled={busySlug === c.slug} onClick={() => remove(c)}
                        className="font-medium text-red-600 hover:text-red-500 disabled:opacity-50">
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Pagination count={count} page={page} onPageChange={setPage} />
    </div>
  );
}
