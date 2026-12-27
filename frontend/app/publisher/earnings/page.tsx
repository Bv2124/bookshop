"use client";

import { useEffect, useState } from "react";
import { getPublisherSummary, listMyEarnings, listMyPayouts } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { formatPriceExact } from "@/lib/format";
import type { EarningEntry, Payout, PublisherSummary } from "@/lib/types";
import EarningsTable from "@/components/publisher/EarningsTable";
import StatCard from "@/components/publisher/StatCard";
import { tbodyCls, theadCls } from "@/components/publisher/ReportTable";
import Pagination from "@/components/Pagination";
import { DashCard, PageHeader } from "@/components/PageKit";
import { Alert, muted, PageLoader } from "@/components/ui";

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
    <div className="space-y-4">
      <PageHeader
        className="!mb-2"
        title="Earnings"
        subtitle={<>Every sale, with Vaasi&apos;s commission and your share. Refunds appear as negative rows.</>}
      />

      {error && <Alert>{error}</Alert>}

      {summary && (
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard index={0} label="Balance due" value={formatPriceExact(summary.balance)} hint="We pay this out manually" accent />
          <StatCard index={1} label="Lifetime earnings" value={formatPriceExact(summary.lifetime_net)} />
          <StatCard index={2} label="Paid out" value={formatPriceExact(summary.paid_out)} />
        </div>
      )}

      <DashCard title="Ledger" meta={count > 0 ? `${count} ${count === 1 ? "entry" : "entries"}` : undefined} index={3} id="ledger">
        {loading ? (
          <PageLoader />
        ) : rows.length === 0 ? (
          <p className={`py-12 text-center text-sm ${muted}`}>No earnings yet.</p>
        ) : (
          <div className="-mx-5 overflow-x-auto">
            <EarningsTable rows={rows} />
          </div>
        )}
        <div className="mt-3 empty:hidden">
          <Pagination
            count={count}
            page={page}
            onPageChange={(p) => {
              setLoading(true);
              setPage(p);
            }}
          />
        </div>
      </DashCard>

      <DashCard title="Payouts received" index={4} id="payouts">
        {payouts.length === 0 ? (
          <p className={`py-10 text-center text-sm ${muted}`}>No payouts yet.</p>
        ) : (
          <div className="-mx-5 -mb-5 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className={theadCls}>
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 text-right font-medium">Amount</th>
                  <th className="px-4 py-3 font-medium">Reference</th>
                  <th className="px-4 py-3 font-medium">Note</th>
                </tr>
              </thead>
              <tbody className={tbodyCls}>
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
          </div>
        )}
      </DashCard>
    </div>
  );
}
