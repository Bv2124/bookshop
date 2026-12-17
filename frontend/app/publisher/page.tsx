"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getPublisherSummary } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { formatPriceExact } from "@/lib/format";
import type { PublisherSummary } from "@/lib/types";
import StatCard from "@/components/publisher/StatCard";
import EarningsTable from "@/components/publisher/EarningsTable";
import { Alert, btnPrimary, card, muted, PageLoader } from "@/components/ui";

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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Publisher dashboard</h1>
          <p className={`text-sm ${muted}`}>
            Vaasi keeps {Number(data.commission_percent)}% of each sale; the rest is yours.
          </p>
        </div>
        <Link href="/publisher/books/new" className={btnPrimary}>➕ Add a book</Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Balance due" value={formatPriceExact(data.balance)} hint="Not yet paid out" accent />
        <StatCard label="Lifetime earnings" value={formatPriceExact(data.lifetime_net)} hint="After commission" />
        <StatCard label="Paid out" value={formatPriceExact(data.paid_out)} />
        <StatCard label="Copies sold" value={data.sales_count} />
      </div>

      <section className={`${card} p-5`} aria-labelledby="catalogue-heading">
        <h2 id="catalogue-heading" className="mb-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Your catalogue ({total})
        </h2>
        <div className="grid gap-3 text-sm sm:grid-cols-4">
          <Link href="/publisher/books?status=approved" className="rounded-md bg-zinc-50 p-3 hover:bg-zinc-100 dark:bg-zinc-950 dark:hover:bg-zinc-800">
            <p className="text-xl font-bold text-zinc-900 dark:text-zinc-100">{b.approved}</p>
            <p className={muted}>Approved</p>
          </Link>
          <Link href="/publisher/books?status=pending" className="rounded-md bg-zinc-50 p-3 hover:bg-zinc-100 dark:bg-zinc-950 dark:hover:bg-zinc-800">
            <p className="text-xl font-bold text-zinc-900 dark:text-zinc-100">{b.pending}</p>
            <p className={muted}>In review</p>
          </Link>
          <Link href="/publisher/books?status=rejected" className="rounded-md bg-zinc-50 p-3 hover:bg-zinc-100 dark:bg-zinc-950 dark:hover:bg-zinc-800">
            <p className="text-xl font-bold text-zinc-900 dark:text-zinc-100">{b.rejected}</p>
            <p className={muted}>Changes requested</p>
          </Link>
          <Link href="/publisher/books?status=draft" className="rounded-md bg-zinc-50 p-3 hover:bg-zinc-100 dark:bg-zinc-950 dark:hover:bg-zinc-800">
            <p className="text-xl font-bold text-zinc-900 dark:text-zinc-100">{b.draft}</p>
            <p className={muted}>Drafts</p>
          </Link>
        </div>
      </section>

      <section className={`${card} overflow-x-auto`} aria-labelledby="recent-heading">
        <div className="flex items-center justify-between px-5 pt-5">
          <h2 id="recent-heading" className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Recent sales</h2>
          <Link href="/publisher/earnings" className="text-sm font-medium text-zinc-700 underline dark:text-zinc-300">
            All earnings
          </Link>
        </div>
        {data.recent.length === 0 ? (
          <p className={`py-10 text-center text-sm ${muted}`}>No sales yet. They&apos;ll show up here as readers buy your books.</p>
        ) : (
          <div className="mt-3"><EarningsTable rows={data.recent} /></div>
        )}
      </section>
    </div>
  );
}
