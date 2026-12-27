"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getPublisherSummary } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { formatPriceExact } from "@/lib/format";
import type { PublisherSummary } from "@/lib/types";
import EarningsTable from "@/components/publisher/EarningsTable";
import { DashCard, Meter, StatCard } from "@/components/PageKit";
import { Alert, btnPrimary, muted, PageLoader } from "@/components/ui";

export default function PublisherDashboard() {
  const [data, setData] = useState<PublisherSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getPublisherSummary()
      .then(setData)
      .catch((err) => setError(friendlyError(err, "Couldn't load your dashboard.")));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <PageLoader />;

  const b = data.books;
  const total = b.draft + b.pending + b.approved + b.rejected;
  const statuses = [
    { key: "approved", label: "Approved", value: b.approved, color: "bg-emerald-500" },
    { key: "pending", label: "In review", value: b.pending, color: "bg-amber-500" },
    { key: "rejected", label: "Changes requested", value: b.rejected, color: "bg-rose-500" },
    { key: "draft", label: "Drafts", value: b.draft, color: "bg-zinc-400" },
  ];
  const lifetime = Number(data.lifetime_net) || 0;
  const paidOut = Number(data.paid_out) || 0;
  const paidPct = lifetime > 0 ? Math.min(100, Math.round((paidOut / lifetime) * 100)) : 0;

  return (
    <div className="space-y-4">
      <div className="anim-fade-up mb-2 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Publisher dashboard</h1>
          <p className={`text-sm ${muted}`}>
            Vaasi keeps {Number(data.commission_percent)}% of each sale; the rest is yours.
          </p>
        </div>
        <Link href="/publisher/books/new" className={btnPrimary}>➕ Add a book</Link>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          index={0}
          href="/publisher/earnings"
          label="Balance due"
          value={Number(data.balance) || 0}
          format={formatPriceExact}
          hint="Not yet paid out"
          accent="bg-teal-500"
        />
        <StatCard
          index={1}
          label="Lifetime earnings"
          value={lifetime}
          format={formatPriceExact}
          hint="After commission"
          accent="bg-indigo-500"
        />
        <StatCard index={2} label="Paid out" value={paidOut} format={formatPriceExact} accent="bg-emerald-500" />
        <StatCard index={3} label="Copies sold" value={data.sales_count} accent="bg-amber-500" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <DashCard title="Your catalogue" meta={`${total} book${total === 1 ? "" : "s"}`} index={4} id="catalogue">
          {total > 0 && (
            <div className="mb-4 flex h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800" aria-hidden="true">
              {statuses.map((st, n) =>
                st.value > 0 ? (
                  <div
                    key={st.key}
                    className={`anim-bar h-full ${st.color}`}
                    style={{ width: `${(st.value / total) * 100}%`, animationDelay: `${200 + n * 120}ms` }}
                  />
                ) : null
              )}
            </div>
          )}
          <ul className="space-y-1 text-sm">
            {statuses.map((st) => (
              <li key={st.key}>
                <Link
                  href={`/publisher/books?status=${st.key}`}
                  className="group -mx-2 flex items-center gap-3 rounded-md px-2 py-1.5 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
                >
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${st.color}`} aria-hidden="true" />
                  <span className="flex-1 text-zinc-600 transition-transform duration-200 group-hover:translate-x-0.5 dark:text-zinc-400">
                    {st.label}
                  </span>
                  <span className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{st.value}</span>
                  <span aria-hidden="true" className="text-zinc-400 transition-transform duration-200 group-hover:translate-x-1">
                    →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </DashCard>

        <DashCard
          title="Recent sales"
          meta={
            <Link href="/publisher/earnings" className="font-medium text-zinc-700 hover:underline dark:text-zinc-300">
              All earnings →
            </Link>
          }
          index={5}
          id="recent"
          className="lg:col-span-2 lg:row-span-2"
        >
          {data.recent.length === 0 ? (
            <p className={`py-10 text-center text-sm ${muted}`}>
              No sales yet. They&apos;ll show up here as readers buy your books.
            </p>
          ) : (
            <div className="-mx-5 -mb-5 overflow-x-auto">
              <EarningsTable rows={data.recent} />
            </div>
          )}
        </DashCard>

        <DashCard title="Payouts" meta={`${paidPct}% paid`} index={6}>
          <div className="mb-1.5 flex justify-between text-sm text-zinc-600 dark:text-zinc-400">
            <span>Paid out</span>
            <span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">{formatPriceExact(paidOut)}</span> of{" "}
              {formatPriceExact(lifetime)}
            </span>
          </div>
          <Meter pct={paidPct} color="bg-emerald-500" label="Share of lifetime earnings paid out" />
          <p className={`mt-4 text-xs ${muted}`}>
            {formatPriceExact(data.balance)} is waiting for the next payout.
          </p>
        </DashCard>
      </div>
    </div>
  );
}
