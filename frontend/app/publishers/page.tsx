"use client";

import { Suspense, useCallback } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { listPublishers, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import Container from "@/components/Container";
import PublisherLogo from "@/components/publisher/PublisherLogo";
import Pagination from "@/components/Pagination";
import SearchBar from "@/components/SearchBar";
import { RowsSkeleton } from "@/components/Skeletons";
import { PageHeader } from "@/components/PageKit";
import { card, LoadError, muted } from "@/components/ui";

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

  const setQuery = useCallback(
    (next: { page?: number; q?: string }) => {
      const qs = new URLSearchParams(params.toString());
      for (const [name, value] of Object.entries(next)) {
        if (value === undefined || value === "" || (name === "page" && value === 1)) qs.delete(name);
        else qs.set(name, String(value));
      }
      const query = qs.toString();
      window.history.replaceState(null, "", query ? `/publishers?${query}` : "/publishers");
    },
    [params]
  );

  return (
    <Container>
      <PageHeader
        className="!mb-4"
        title="Publishers"
        subtitle="Independent publishers and authors selling their books on Vaasi."
        actions={
          <Link
            href="/publisher/apply"
            className="group text-sm font-medium text-zinc-700 underline underline-offset-2 dark:text-zinc-300"
          >
            Sell on Vaasi{" "}
            <span className="inline-block transition-transform duration-200 group-hover:translate-x-1">→</span>
          </Link>
        }
      />

      <div className="anim-fade-up mb-4" style={{ animationDelay: "60ms" }}>
        <SearchBar
          initial={search}
          placeholder="Search publishers…"
          label="Search publishers"
          onSearch={(v) => setQuery({ q: v, page: 1 })}
        />
      </div>

      {error ? (
        <LoadError message="Couldn't load publishers." onRetry={reload} />
      ) : loading ? (
        <RowsSkeleton count={6} rowClassName="h-24" />
      ) : items.length === 0 ? (
        <div className={`${card} anim-fade-up py-20 text-center`}>
          <p className={muted}>{search ? <>No publishers match “{search}”.</> : <>No publishers yet.</>}</p>
        </div>
      ) : (
        <ul
          className={`grid gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-3 ${stale ? "opacity-60" : ""}`}
          aria-busy={stale}
        >
          {items.map((p, n) => (
            <li key={p.id} className="anim-fade-up" style={{ animationDelay: `${Math.min(120 + n * 40, 600)}ms` }}>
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
