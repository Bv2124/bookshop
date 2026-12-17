"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { listPublishers } from "@/lib/api";
import type { PublisherCard } from "@/lib/types";
import Container from "@/components/Container";
import PublisherLogo from "@/components/publisher/PublisherLogo";
import Pagination from "@/components/Pagination";
import SearchBar from "@/components/SearchBar";
import { Alert, card, muted, PageLoader } from "@/components/ui";

function pageParam(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

function PublishersInner() {
  const params = useSearchParams();
  const router = useRouter();
  const page = pageParam(params.get("page"));
  const search = params.get("q") ?? "";

  const key = `${page}|${search}`;
  const [result, setResult] = useState<{
    key: string;
    items: PublisherCard[];
    count: number;
    error: string | null;
  } | null>(null);
  const loading = result?.key !== key;
  const items = result?.items ?? [];
  const count = result?.count ?? 0;
  const error = loading ? null : result.error;

  const setQuery = useCallback(
    (next: { page?: number; q?: string }) => {
      const qs = new URLSearchParams(params.toString());
      for (const [name, value] of Object.entries(next)) {
        if (value === undefined || value === "" || (name === "page" && value === 1)) qs.delete(name);
        else qs.set(name, String(value));
      }
      const query = qs.toString();
      router.replace(query ? `/publishers?${query}` : "/publishers", { scroll: false });
    },
    [params, router]
  );

  useEffect(() => {
    let cancelled = false;
    listPublishers({ page, search })
      .then((res) => {
        if (!cancelled) setResult({ key, items: res.results, count: res.count, error: null });
      })
      .catch(() => {
        if (!cancelled) setResult({ key, items: [], count: 0, error: "Couldn't load publishers." });
      });
    return () => {
      cancelled = true;
    };
  }, [key, page, search]);

  return (
    <Container>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">Publishers</h1>
          <p className={`mt-1 ${muted}`}>Independent publishers and authors selling their books on Vaasi.</p>
        </div>
        <Link href="/publisher/apply" className="text-sm font-medium text-zinc-700 underline underline-offset-2 dark:text-zinc-300">
          Sell on Vaasi →
        </Link>
      </div>

      <div className="mb-6">
        <SearchBar
          initial={search}
          placeholder="Search publishers…"
          label="Search publishers"
          onSearch={(v) => setQuery({ q: v, page: 1 })}
        />
      </div>

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}

      {loading ? (
        <PageLoader />
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 py-20 text-center dark:border-zinc-700">
          <p className={muted}>{search ? <>No publishers match “{search}”.</> : <>No publishers yet.</>}</p>
        </div>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((p) => (
            <li key={p.id}>
              <Link
                href={`/publishers/${p.slug}`}
                className={`${card} flex h-full items-start gap-4 p-4 transition-shadow hover:shadow-md`}
              >
                <PublisherLogo src={p.logo} name={p.display_name} className="h-14 w-14 shrink-0 rounded-lg text-xl" />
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

      <div className="mt-6">
        <Pagination count={count} page={page} onPageChange={(p) => setQuery({ page: p })} />
      </div>
    </Container>
  );
}

export default function PublishersPage() {
  return (
    <Suspense fallback={<Container><PageLoader /></Container>}>
      <PublishersInner />
    </Suspense>
  );
}
