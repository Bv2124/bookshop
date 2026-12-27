"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { listAdminPublishers } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { formatPriceExact } from "@/lib/format";
import type { AdminPublisherRow, PublisherStatus } from "@/lib/types";
import Pagination from "@/components/Pagination";
import { PublisherStatusBadge } from "@/components/publisher/StatusBadge";
import { PageHeader } from "@/components/PageKit";
import { Alert, card, input, muted, PageLoader } from "@/components/ui";

const TABS: { value: PublisherStatus | ""; label: string }[] = [
  { value: "", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "suspended", label: "Suspended" },
];

function PublishersInner() {
  const params = useSearchParams();
  const initial = params.get("status") as PublisherStatus | null;

  const [rows, setRows] = useState<AdminPublisherRow[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<PublisherStatus | "">(
    TABS.some((t) => t.value === initial) ? (initial ?? "") : ""
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    listAdminPublishers({ page, search, status })
      .then((res) => {
        setRows(res.results);
        setCount(res.count);
        setError(null);
      })
      .catch((err) => setError(friendlyError(err, "Couldn't load publishers.")))
      .finally(() => setLoading(false));
  }, [page, search, status]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  return (
    <div className="space-y-4">
      <PageHeader
        className="!mb-2"
        title="Publishers"
        subtitle={`${count} ${count === 1 ? "publisher" : "publishers"}`}
      />

      {error && <Alert>{error}</Alert>}

      {/* Filters and table share one card. */}
      <div
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up overflow-hidden transition-shadow duration-300 hover:shadow-md`}
      >
      <div className="flex flex-wrap items-center gap-3 border-b border-zinc-100 p-4 dark:border-zinc-800">
        <div role="tablist" aria-label="Filter by status" className="flex flex-wrap gap-1">
          {TABS.map((t) => {
            const active = status === t.value;
            return (
              <button
                key={t.value || "all"}
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setPage(1);
                  setStatus(t.value);
                }}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <input
          className={`${input} max-w-xs`}
          placeholder="Search name, username or email…"
          aria-label="Search publishers"
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
        />
      </div>

      <div className="overflow-x-auto">
        {loading ? (
          <PageLoader />
        ) : rows.length === 0 ? (
          <p className={`py-16 text-center text-sm ${muted}`}>No publishers found.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Publisher</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Books</th>
                <th className="px-4 py-3 text-right font-medium">Commission</th>
                <th className="px-4 py-3 text-right font-medium">Balance due</th>
                <th className="px-4 py-3 font-medium">Applied</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {rows.map((r) => (
                <tr key={r.id} className="transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                  <td className="px-4 py-3">
                    <Link href={`/admin/publishers/${r.id}`} className="font-medium text-zinc-900 hover:underline dark:text-zinc-100">
                      {r.display_name}
                    </Link>
                    <p className={`text-xs ${muted}`}>{r.user.username} · {r.user.email}</p>
                  </td>
                  <td className="px-4 py-3"><PublisherStatusBadge status={r.status} /></td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {r.book_count}
                    {r.pending_books > 0 && (
                      <span className="ml-1 text-xs text-amber-700 dark:text-amber-400">({r.pending_books} in review)</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{Number(r.commission_percent)}%</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatPriceExact(r.balance)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-zinc-600 dark:text-zinc-400">
                    {new Date(r.created_at).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      </div>
      <Pagination count={count} page={page} onPageChange={setPage} />
    </div>
  );
}

export default function AdminPublishersPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <PublishersInner />
    </Suspense>
  );
}
