"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { listAdminPublishers } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { formatPriceExact } from "@/lib/format";
import type { AdminPublisherRow, PublisherStatus } from "@/lib/types";
import Pagination from "@/components/Pagination";
import { PublisherStatusBadge } from "@/components/publisher/StatusBadge";
import { PageHeader } from "@/components/PageKit";
import {
  CardFooter,
  FilterPills,
  orderingParam,
  SearchInput,
  SortHeader,
  TableShell,
  type SortState,
} from "@/components/admin/TableKit";
import { Alert, card, muted, PageLoader } from "@/components/ui";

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
  const [loaded, setLoaded] = useState(false);
  const [sort, setSort] = useState<SortState>({ field: "created_at", dir: "desc" });
  const onSort = (s: SortState) => {
    setPage(1);
    setSort(s);
  };
  const [error, setError] = useState<string | null>(null);
  // Only the newest request may update the table (typing fast can't show stale rows).
  const latestRequest = useRef(0);

  const load = useCallback(() => {
    const request = ++latestRequest.current;
    setLoading(true);
    listAdminPublishers({ page, search, status, ordering: orderingParam(sort) })
      .then((res) => {
        if (request !== latestRequest.current) return;
        setRows(res.results);
        setCount(res.count);
        setError(null);
        setLoaded(true);
      })
      .catch((err) => {
        if (request === latestRequest.current) setError(friendlyError(err, "Couldn't load publishers."));
      })
      .finally(() => {
        if (request === latestRequest.current) setLoading(false);
      });
  }, [page, search, status, sort]);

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
      <div style={{ animationDelay: "60ms" }} className={`${card} anim-fade-up overflow-hidden`}>
      <div className="flex flex-wrap items-center gap-3 border-b border-zinc-100 p-4 dark:border-zinc-800">
        <FilterPills
          label="Filter by status"
          options={TABS}
          value={status}
          onChange={(v) => {
            setPage(1);
            setStatus(v);
          }}
        />
        <SearchInput
          label="Search publishers"
          placeholder="Search name, username or email…"
          className="max-w-xs"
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
          empty={rows.length === 0 ? <p className={`py-16 text-center text-sm ${muted}`}>No publishers found.</p> : undefined}
        >
          <table className="w-full text-sm">
            <thead className="border-b border-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              <tr>
                <SortHeader label="Publisher" field="display_name" sort={sort} onSort={onSort} />
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Books</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Commission</th>
                <SortHeader label="Balance due" field="balance_amt" sort={sort} onSort={onSort} align="right" />
                <SortHeader label="Applied" field="created_at" sort={sort} onSort={onSort} />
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
                      <Link href="/admin/submissions" className="ml-1 text-xs font-medium text-amber-700 hover:underline dark:text-amber-400">({r.pending_books} in review)</Link>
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
        </TableShell>
      </div>
      <CardFooter>
        <Pagination count={count} page={page} onPageChange={setPage} />
      </CardFooter>
      </div>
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
