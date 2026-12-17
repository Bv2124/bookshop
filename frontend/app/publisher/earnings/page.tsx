"use client";

import { useEffect, useState } from "react";
import { getPublisherSummary, listMyEarnings, listMyPayouts } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { formatPriceExact } from "@/lib/format";
import type { EarningEntry, Payout, PublisherSummary } from "@/lib/types";
import EarningsTable from "@/components/publisher/EarningsTable";
import StatCard from "@/components/publisher/StatCard";
import Pagination from "@/components/Pagination";
import { Alert, card, muted, PageLoader } from "@/components/ui";

export default function PublisherEarningsPage() {
  const [summary, setSummary] = useState<PublisherSummary | null>(null);
  const [rows, setRows] = useState<EarningEntry[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([getPublisherSummary(), listMyPayouts()])
      .then(([s, p]) => {
        setSummary(s);
        setPayouts(p);
      })
      .catch((err) => setError(friendlyError(err, "Couldn't load your earnings.")));
  }, []);

  useEffect(() => {
    listMyEarnings({ page })
      .then((res) => {
        setRows(res.results);
        setCount(res.count);
      })
      .catch((err) => setError(friendlyError(err, "Couldn't load your earnings.")))
      .finally(() => setLoading(false));
  }, [page]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Earnings</h1>
          <p className={`text-sm ${muted}`}>
            Every sale, with Vaasi&apos;s commission and your share. Refunds appear as negative rows.
          </p>
        </div>
      </div>

      {error && <Alert>{error}</Alert>}

      {summary && (
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard label="Balance due" value={formatPriceExact(summary.balance)} hint="We pay this out manually" accent />
          <StatCard label="Lifetime earnings" value={formatPriceExact(summary.lifetime_net)} />
          <StatCard label="Paid out" value={formatPriceExact(summary.paid_out)} />
        </div>
      )}

      <section className={`${card} overflow-x-auto`} aria-labelledby="ledger-heading">
        <h2 id="ledger-heading" className="px-5 pt-5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">Ledger</h2>
        {loading ? (
          <PageLoader />
        ) : rows.length === 0 ? (
          <p className={`py-12 text-center text-sm ${muted}`}>No earnings yet.</p>
        ) : (
          <div className="mt-3"><EarningsTable rows={rows} /></div>
        )}
      </section>
      <Pagination
        count={count}
        page={page}
        onPageChange={(p) => {
          setLoading(true);
          setPage(p);
        }}
      />

      <section className={`${card} overflow-x-auto`} aria-labelledby="payouts-heading">
        <h2 id="payouts-heading" className="px-5 pt-5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">Payouts received</h2>
        {payouts.length === 0 ? (
          <p className={`py-10 text-center text-sm ${muted}`}>No payouts yet.</p>
        ) : (
          <table className="mt-3 w-full text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Reference</th>
                <th className="px-4 py-3 font-medium">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {payouts.map((p) => (
                <tr key={p.id}>
                  <td className="whitespace-nowrap px-4 py-3 text-zinc-600 dark:text-zinc-400">{new Date(p.created_at).toLocaleDateString()}</td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{formatPriceExact(p.amount)}</td>
                  <td className="px-4 py-3">{p.reference}</td>
                  <td className={`px-4 py-3 ${muted}`}>{p.note || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
