"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getAdminStats } from "@/lib/api";
import type { AdminStats } from "@/lib/types";
import { formatPriceExact } from "@/lib/format";
import FunnelPanel from "@/components/admin/FunnelPanel";
import { Alert, btnPrimary, btnSecondary, card, PageLoader } from "@/components/ui";

function StatCard({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: string | number;
  hint?: string;
  accent: string;
}) {
  return (
    <div className={`${card} overflow-hidden p-5`}>
      <div className={`mb-2 h-1 w-10 rounded-full ${accent}`} />
      <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">{label}</p>
      <p className="mt-1 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">{value}</p>
      {hint && <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{hint}</p>}
    </div>
  );
}

export default function AdminDashboard() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAdminStats()
      .then(setStats)
      .catch(() => setError("Couldn't load dashboard stats."));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!stats)
    return (
      <PageLoader />
    );

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Dashboard</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Overview of Vaasi.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/books/new" className={btnPrimary}>
            ➕ Add books
          </Link>
          <Link href="/admin/collections/new" className={btnSecondary}>
            🗂️ New collection
          </Link>
          <Link href="/admin/books" className={btnSecondary}>
            Manage catalogue
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
        <StatCard
          label="Books"
          value={stats.books}
          hint={`${stats.published_books} live · ${stats.draft_books} draft`}
          accent="bg-indigo-500"
        />
        <StatCard
          label="Collections"
          value={stats.collections}
          accent="bg-violet-500"
        />
        <StatCard
          label="Users"
          value={stats.users}
          hint={`${stats.staff} admin${stats.staff === 1 ? "" : "s"}`}
          accent="bg-emerald-500"
        />
        <StatCard
          label="Purchases"
          value={stats.purchases}
          accent="bg-amber-500"
        />
        <StatCard
          label="Revenue"
          value={formatPriceExact(stats.revenue)}
          hint="Verified payments (excludes dev and free orders)"
          accent="bg-rose-500"
        />
      </div>

      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        Marketplace
      </h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <Link href="/admin/publishers?status=pending" className="block rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-zinc-100">
          <StatCard
            label="Publisher applications"
            value={stats.pending_publishers ?? 0}
            hint="Waiting for approval"
            accent="bg-sky-500"
          />
        </Link>
        <Link href="/admin/submissions" className="block rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-zinc-100">
          <StatCard
            label="Books in review"
            value={stats.pending_books ?? 0}
            hint="Submitted by publishers"
            accent="bg-orange-500"
          />
        </Link>
        <Link href="/admin/reports" className="block rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-zinc-100">
          <StatCard
            label="Publisher balance due"
            value={formatPriceExact(stats.publisher_balance_due ?? 0)}
            hint="Owed to publishers, not yet paid out"
            accent="bg-teal-500"
          />
        </Link>
      </div>

      <FunnelPanel />

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className={`${card} p-5`}>
          <h2 className="mb-3 text-sm font-semibold text-zinc-700 dark:text-zinc-300">
            Media coverage
          </h2>
          <ul className="space-y-3 text-sm">
            {[
              { label: "📄 PDF (read)", value: stats.with_pdf },
              { label: "🎧 Audio (listen)", value: stats.with_audio },
              { label: "🎬 Video (watch)", value: stats.with_video },
            ].map((m) => {
              const pct = stats.books ? Math.round((m.value / stats.books) * 100) : 0;
              return (
                <li key={m.label}>
                  <div className="mb-1 flex justify-between text-zinc-600 dark:text-zinc-400">
                    <span>{m.label}</span>
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">
                      {m.value} / {stats.books}
                    </span>
                  </div>
                  <div
                    className="h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"
                    role="progressbar"
                    aria-label={m.label}
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="h-full rounded-full bg-zinc-900 dark:bg-zinc-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className={`${card} p-5`}>
          <h2 className="mb-3 text-sm font-semibold text-zinc-700 dark:text-zinc-300">
            Recent purchases
          </h2>
          {stats.recent_purchases.length === 0 ? (
            <p className="text-sm text-zinc-500 dark:text-zinc-400">No purchases yet.</p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 text-sm">
              {stats.recent_purchases.map((p, i) => (
                <li key={i} className="flex items-center justify-between py-2">
                  <span className="min-w-0">
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">{p.username}</span>
                    <span className="text-zinc-500 dark:text-zinc-400"> bought </span>
                    <span className="truncate text-zinc-700 dark:text-zinc-300">{p.book_title}</span>
                  </span>
                  <span className="ml-3 shrink-0 font-medium text-emerald-700 dark:text-emerald-400">
                    {formatPriceExact(p.price_paid)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
