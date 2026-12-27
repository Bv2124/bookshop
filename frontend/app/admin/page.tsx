"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getAdminStats } from "@/lib/api";
import type { AdminStats } from "@/lib/types";
import { formatPriceExact } from "@/lib/format";
import FunnelCards from "@/components/admin/FunnelPanel";
import { Disclosure } from "@/components/admin/FormKit";
import { IconBuilding, IconInbox, IconLayers, IconPlus, IconWallet } from "@/components/admin/icons";
import { DashCard, Meter, StatCard } from "@/components/PageKit";
import { Alert, btnPrimary, btnSecondary, card, muted, Skeleton } from "@/components/ui";

function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return mins <= 1 ? "just now" : `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

/** One "waiting on you" line: amber and linked when > 0, calm when clear. */
function ActionRow({
  href,
  label,
  value,
  shown,
  Icon,
}: {
  href: string;
  label: string;
  value: number;
  shown: string;
  Icon: (p: { className?: string }) => React.ReactElement;
}) {
  const waiting = value > 0;
  return (
    <li>
      <Link
        href={href}
        className={`flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors ${
          waiting
            ? "bg-amber-50 text-amber-900 hover:bg-amber-100 dark:bg-amber-950/30 dark:text-amber-200 dark:hover:bg-amber-950/50"
            : "text-zinc-600 hover:bg-zinc-50 dark:text-zinc-400 dark:hover:bg-zinc-800/60"
        }`}
      >
        <Icon className={`h-4 w-4 ${waiting ? "text-amber-600 dark:text-amber-400" : ""}`} />
        <span className="flex-1">{label}</span>
        <span className={`font-semibold tabular-nums ${waiting ? "" : "text-zinc-400 dark:text-zinc-500"}`}>{shown}</span>
        <span aria-hidden="true">→</span>
      </Link>
    </li>
  );
}

/** "▲ 12% vs previous 7 days" from the two 7-day revenue totals. */
function RevenueTrend({ now, before }: { now: number; before: number }) {
  if (now === 0 && before === 0) {
    return <span className={`text-sm ${muted}`}>No sales in the last 14 days</span>;
  }
  const up = now >= before;
  const pct = before > 0 ? Math.round(((now - before) / before) * 100) : null;
  const tone = up ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400";
  return (
    <span className="text-sm">
      <span className={`font-semibold ${tone}`}>
        <span aria-hidden="true">{up ? "▲" : "▼"}</span>{" "}
        <span className="sr-only">{up ? "Up" : "Down"} </span>
        {pct === null ? "new" : `${Math.abs(pct)}%`}
      </span>
      <span className={muted}>
        {" "}· {formatPriceExact(now)} in the last 7 days vs {formatPriceExact(before)} the 7 days before
      </span>
    </span>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <span className="sr-only" role="status">Loading the dashboard…</span>
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-40 lg:col-span-2" />
        <Skeleton className="h-40" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}
      </div>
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

  const header = (
    <div className="anim-fade-up mb-2 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Dashboard</h1>
        <p className={`text-sm ${muted}`}>What needs you today, then how Vaasi is doing.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href="/admin/books/new" className={btnPrimary}>
          <IconPlus /> Add books
        </Link>
        <Link href="/admin/collections/new" className={btnSecondary}>
          <IconLayers /> New collection
        </Link>
      </div>
    </div>
  );

  if (error) return <div className="space-y-4">{header}<Alert>{error}</Alert></div>;
  if (!stats) return <div className="space-y-4">{header}<DashboardSkeleton /></div>;

  const pendingPublishers = stats.pending_publishers ?? 0;
  const pendingBooks = stats.pending_books ?? 0;
  const balanceDue = Number(stats.publisher_balance_due ?? 0) || 0;
  const actionCount = (pendingPublishers > 0 ? 1 : 0) + (pendingBooks > 0 ? 1 : 0) + (balanceDue > 0 ? 1 : 0);
  const latest = stats.recent_purchases[0];

  const coverage = [
    { label: "PDF (read)", value: stats.with_pdf, color: "bg-indigo-500" },
    { label: "Audio (listen)", value: stats.with_audio, color: "bg-violet-500" },
    { label: "Video (watch)", value: stats.with_video, color: "bg-rose-500" },
  ];

  return (
    <div className="space-y-4">
      {header}

      {/* Hero row: the headline number, and what's waiting on you (Visual hierarchy). */}
      <div className="grid gap-4 lg:grid-cols-3">
        <section aria-labelledby="dash-revenue" className={`${card} anim-fade-up p-6 lg:col-span-2`}>
          <h2 id="dash-revenue" className={`text-sm font-medium ${muted}`}>Revenue</h2>
          <p className="mt-1 text-4xl font-bold tracking-tight text-zinc-900 tabular-nums dark:text-zinc-100 sm:text-5xl">
            {formatPriceExact(Number(stats.revenue) || 0)}
          </p>
          <p className={`mt-1 text-xs ${muted}`}>Verified payments, all time (excludes dev and free orders).</p>
          {stats.revenue_7d !== undefined && (
            <div className="mt-3">
              <RevenueTrend now={Number(stats.revenue_7d) || 0} before={Number(stats.revenue_prev_7d) || 0} />
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <span>
              <span className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {stats.purchases.toLocaleString("en-IN")}
              </span>{" "}
              <span className={muted}>purchases</span>
            </span>
            {latest ? (
              <span>
                <span className={muted}>Latest sale </span>
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">{formatPriceExact(latest.price_paid)}</span>
                <span className={muted}> · {timeAgo(latest.purchased_at)}</span>
              </span>
            ) : (
              <span className={muted}>No sales yet</span>
            )}
          </div>
        </section>

        <section
          aria-labelledby="dash-action"
          style={{ animationDelay: "60ms" }}
          className={`${card} anim-fade-up p-5 ${actionCount ? "!border-amber-300 dark:!border-amber-800/70" : ""}`}
        >
          <h2 id="dash-action" className="mb-3 flex items-center justify-between text-sm font-semibold text-zinc-800 dark:text-zinc-200">
            Needs your action
            {actionCount === 0 && <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">All clear</span>}
          </h2>
          <ul className="space-y-1">
            <ActionRow href="/admin/publishers?status=pending" label="Publisher applications" value={pendingPublishers}
              shown={String(pendingPublishers)} Icon={IconBuilding} />
            <ActionRow href="/admin/submissions" label="Books in review" value={pendingBooks}
              shown={String(pendingBooks)} Icon={IconInbox} />
            <ActionRow href="/admin/reports" label="Balance due to publishers" value={balanceDue}
              shown={formatPriceExact(balanceDue)} Icon={IconWallet} />
          </ul>
        </section>
      </div>

      {/* Catalogue at a glance: secondary numbers, smaller. */}
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard index={2} href="/admin/books" label="Books" value={stats.books}
          hint={`${stats.published_books} live · ${stats.draft_books} draft`} accent="bg-indigo-500" />
        <StatCard index={3} href="/admin/collections" label="Collections" value={stats.collections} accent="bg-violet-500" />
        <StatCard index={4} href="/admin/users" label="Users" value={stats.users}
          hint={`${stats.staff} admin${stats.staff === 1 ? "" : "s"}`} accent="bg-emerald-500" />
      </div>

      <DashCard
        title="Recent purchases"
        meta={stats.recent_purchases.length ? `Latest ${stats.recent_purchases.length}` : undefined}
        index={6}
      >
        {stats.recent_purchases.length === 0 ? (
          <p className={`text-sm ${muted}`}>No purchases yet.</p>
        ) : (
          <ul className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
            {stats.recent_purchases.map((p, i) => (
              <li key={i} className="flex items-center justify-between py-2">
                <span className="min-w-0 truncate">
                  <span className="font-medium text-zinc-900 dark:text-zinc-100">{p.username}</span>
                  <span className={muted}> bought </span>
                  <span className="text-zinc-700 dark:text-zinc-300">{p.book_title}</span>
                  <span className={`text-xs ${muted}`}> · {timeAgo(p.purchased_at)}</span>
                </span>
                <span className="ml-3 shrink-0 font-medium tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatPriceExact(p.price_paid)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DashCard>

      {/* Deeper analytics on demand (Progressive disclosure, Miller). */}
      <Disclosure title="More analytics" summary="Sales funnel, top viewed books, free samples, finishing rate, media coverage">
        <div className="grid grid-flow-row-dense gap-4 lg:grid-cols-3">
          <FunnelCards start={0} />
          <DashCard title="Media coverage" meta={`${stats.books} books`} index={6}>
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
        </div>
      </Disclosure>
    </div>
  );
}
