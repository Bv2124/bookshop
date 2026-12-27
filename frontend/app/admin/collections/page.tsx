"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { deleteCollection, listCollections } from "@/lib/api";
import type { Collection } from "@/lib/types";
import { formatPrice } from "@/lib/format";
import { toast } from "@/lib/toast";
import Pagination from "@/components/Pagination";
import { PageHeader } from "@/components/PageKit";
import { BookStatusBadge } from "@/components/publisher/StatusBadge";
import { IconExternal, IconPlus } from "@/components/admin/icons";
import { CardFooter, RowActions, rowBtn, rowBtnDanger, SearchInput, TableShell } from "@/components/admin/TableKit";
import { Alert, Badge, btnPrimary, card } from "@/components/ui";

export default function AdminCollectionsPage() {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busySlug, setBusySlug] = useState<string | null>(null);
  // Only the newest search may update the table (a slow early answer can't win).
  const latestRequest = useRef(0);

  const load = useCallback(() => {
    const request = ++latestRequest.current;
    setLoading(true);
    listCollections({ page, search })
      .then((res) => {
        if (request !== latestRequest.current) return;
        setCollections(res.results);
        setCount(res.count);
        setError(null);
        setLoaded(true);
      })
      .catch(() => {
        if (request === latestRequest.current) setError("Couldn't load collections.");
      })
      .finally(() => {
        if (request === latestRequest.current) setLoading(false);
      });
  }, [page, search]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  async function remove(c: Collection) {
    if (!window.confirm(`Delete collection “${c.title}”? The books inside are not deleted.`)) return;
    setBusySlug(c.slug);
    setError(null);
    try {
      await deleteCollection(c.slug);
      toast(`Collection “${c.title}” deleted.`);
      load();
    } catch (err) {
      // A 409 says how many readers bought it and to unpublish instead.
      setError(err instanceof Error && err.message ? err.message : "Couldn't delete that collection.");
    } finally {
      setBusySlug(null);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        className="!mb-2"
        title="Collections"
        subtitle={`${count} total`}
        actions={
          <Link href="/admin/collections/new" className={btnPrimary}>
            <IconPlus /> New collection
          </Link>
        }
      />

      {error && <Alert>{error}</Alert>}

      {/* Search, table and pager share one card. */}
      <div style={{ animationDelay: "60ms" }} className={`${card} anim-fade-up overflow-hidden`}>
        <div className="border-b border-zinc-100 p-4 dark:border-zinc-800">
          <SearchInput
            label="Search collections"
            value={search}
            onChange={(v) => {
              setPage(1);
              setSearch(v);
            }}
          />
        </div>
        <div className="overflow-x-auto">
          <TableShell
            loading={loading}
            initial={!loaded && loading}
            empty={
              collections.length === 0 ? (
                <p className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
                  {search ? "No collections match that search." : "No collections yet."}{" "}
                  <Link href="/admin/collections/new" className="font-medium underline">Create one</Link>
                </p>
              ) : undefined
            }
          >
            <table className="w-full text-sm">
              <thead className="border-b border-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Collection</th>
                  <th scope="col" className="px-4 py-3 font-medium">Books</th>
                  <th scope="col" className="px-4 py-3 font-medium">Access</th>
                  <th scope="col" className="px-4 py-3 font-medium">Status</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {collections.map((c) => (
                  <tr key={c.id} className="transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                    <td className="px-4 py-3">
                      <Link href={`/admin/collections/${c.slug}/edit`} className="font-medium text-zinc-900 hover:underline dark:text-zinc-100">
                        {c.title}
                      </Link>
                      <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{c.tagline || c.slug}</p>
                    </td>
                    <td className="px-4 py-3 tabular-nums text-zinc-700 dark:text-zinc-300">{c.book_count}</td>
                    <td className="px-4 py-3">
                      {c.is_open ? (
                        <Badge tone="blue">Free to read</Badge>
                      ) : Number(c.price) > 0 ? (
                        <Badge tone="zinc">{formatPrice(c.price)} bundle</Badge>
                      ) : (
                        <Badge tone="zinc">Books sold singly</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <BookStatusBadge published={c.is_published} />
                        {c.is_featured && <Badge tone="violet">Featured</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <RowActions
                        danger={
                          <button type="button" disabled={busySlug === c.slug} onClick={() => remove(c)}
                            className={rowBtnDanger} aria-label={`Delete ${c.title}`}>
                            Delete
                          </button>
                        }
                      >
                        <Link href={`/collections/${c.slug}`} target="_blank" className={rowBtn}
                          aria-label={`View ${c.title} (opens in a new tab)`}>
                          View <IconExternal className="h-3 w-3" />
                        </Link>
                        <Link href={`/admin/collections/${c.slug}/edit`} className={rowBtn} aria-label={`Edit ${c.title}`}>
                          Edit
                        </Link>
                      </RowActions>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableShell>
        </div>
        <CardFooter>
          <Pagination count={count} page={page} onPageChange={setPage} />
        </CardFooter>
      </div>
    </div>
  );
}
