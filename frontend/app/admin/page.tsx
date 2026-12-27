"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getAdminStats } from "@/lib/api";
import type { AdminStats } from "@/lib/types";
import { formatPriceExact } from "@/lib/format";
import FunnelCards from "@/components/admin/FunnelPanel";
import { DashCard, Meter, StatCard } from "@/components/PageKit";
import { Alert, btnPrimary, btnSecondary, PageLoader } from "@/components/ui";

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

  const coverage = [
    { label: "📄 PDF (read)", value: stats.with_pdf, color: "bg-indigo-500" },
    { label: "🎧 Audio (listen)", value: stats.with_audio, color: "bg-violet-500" },
    { label: "🎬 Video (watch)", value: stats.with_video, color: "bg-rose-500" },
  ];

  return (
    <div className="space-y-4">
      <div className="anim-fade-up mb-2 flex flex-wrap items-center justify-between gap-3">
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

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          index={0}
          label="Books"
          value={stats.books}
          hint={`${stats.published_books} live · ${stats.draft_books} draft`}
          accent="bg-indigo-500"
        />
        <StatCard index={1} label="Collections" value={stats.collections} accent="bg-violet-500" />
        <StatCard
          index={2}
          label="Users"
          value={stats.users}
          hint={`${stats.staff} admin${stats.staff === 1 ? "" : "s"}`}
          accent="bg-emerald-500"
        />
        <StatCard index={3} label="Purchases" value={stats.purchases} accent="bg-amber-500" />
        <StatCard
          index={4}
          label="Revenue"
          value={Number(stats.revenue) || 0}
          format={formatPriceExact}
          hint="Verified payments (excludes dev and free orders)"
          accent="bg-rose-500"
        />
        <StatCard
          index={5}
          href="/admin/publishers?status=pending"
          label="Publisher applications"
          value={stats.pending_publishers ?? 0}
          hint="Waiting for approval"
          accent="bg-sky-500"
        />
        <StatCard
          index={6}
          href="/admin/submissions"
          label="Books in review"
          value={stats.pending_books ?? 0}
          hint="Submitted by publishers"
          accent="bg-orange-500"
        />
        <StatCard
          index={7}
          href="/admin/reports"
          label="Publisher balance due"
          value={Number(stats.publisher_balance_due ?? 0) || 0}
          format={formatPriceExact}
          hint="Owed to publishers, not yet paid out"
          accent="bg-teal-500"
        />
      </div>

      <div className="grid grid-flow-row-dense gap-4 lg:grid-cols-3">
        <FunnelCards start={8} />

        <DashCard title="Media coverage" meta={`${stats.books} books`} index={13}>
          <ul className="space-y-4 text-sm">
            {coverage.map((m, n) => {
              const pct = stats.books ? Math.round((m.value / stats.books) * 100) : 0;
              return (
                <li key={m.label}>
                  <div className="mb-1.5 flex justify-between text-zinc-600 dark:text-zinc-400">
                    <span>{m.label}</span>
                    <span>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">{m.value}</span> / {stats.books}
                    </span>
                  </div>
                  <Meter pct={pct} color={m.color} delay={n * 120} label={m.label} />
                </li>
              );
            })}
          </ul>
        </DashCard>

        <DashCard
          title="Recent purchases"
          meta={stats.recent_purchases.length ? `Latest ${stats.recent_purchases.length}` : undefined}
          index={14}
          className="lg:col-span-2"
        >
          {stats.recent_purchases.length === 0 ? (
            <p className="text-sm text-zinc-500 dark:text-zinc-400">No purchases yet.</p>
          ) : (
            <ul className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
              {stats.recent_purchases.map((p, i) => (
                <li
                  key={i}
                  style={{ animationDelay: `${300 + i * 40}ms` }}
                  className="anim-fade-up -mx-2 flex items-center justify-between rounded-md px-2 py-2 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
                >
                  <span className="min-w-0 truncate">
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">{p.username}</span>
                    <span className="text-zinc-500 dark:text-zinc-400"> bought </span>
                    <span className="text-zinc-700 dark:text-zinc-300">{p.book_title}</span>
                  </span>
                  <span className="ml-3 shrink-0 font-medium text-emerald-700 dark:text-emerald-400">
                    {formatPriceExact(p.price_paid)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DashCard>
      </div>
    </div>
  );
}
