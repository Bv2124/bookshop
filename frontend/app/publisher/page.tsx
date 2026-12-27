"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getMyPublisher, getPublisherSummary } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { formatPriceExact } from "@/lib/format";
import { safeStorage } from "@/lib/storage";
import type { PublisherProfile, PublisherSummary } from "@/lib/types";
import EarningsTable from "@/components/publisher/EarningsTable";
import { IconCheck, IconPlus, IconX } from "@/components/admin/icons";
import { DashCard, Meter, StatCard } from "@/components/PageKit";
import { Alert, btnPrimary, card, muted, Skeleton } from "@/components/ui";

const SEEN_LIVE = "vaasi:publisher-live-seen";
const SEEN_SALE = "vaasi:publisher-first-sale-seen";
const SETUP_HIDDEN = "vaasi:publisher-setup-hidden";

/** One-time celebration (Peak-end): shown once, dismissible, remembered locally. */
function Celebrate({ title, text, cta, onClose }: { title: string; text: string; cta?: React.ReactNode; onClose: () => void }) {
  return (
    <div role="status" className="anim-pop flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-emerald-900 dark:text-emerald-200">{title}</p>
        <p className="mt-0.5 text-sm text-emerald-800 dark:text-emerald-300">{text}</p>
        {cta && <div className="mt-2">{cta}</div>}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Dismiss"
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-emerald-800 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/40 sm:h-8 sm:w-8"
      >
        <IconX />
      </button>
    </div>
  );
}

export default function PublisherDashboard() {
  const [data, setData] = useState<PublisherSummary | null>(null);
  const [profile, setProfile] = useState<PublisherProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState(() => ({
    live: safeStorage.get(SEEN_LIVE) === "1",
    sale: safeStorage.get(SEEN_SALE) === "1",
    setup: safeStorage.get(SETUP_HIDDEN) === "1",
  }));
  const dismiss = (key: "live" | "sale" | "setup", storageKey: string) => {
    safeStorage.set(storageKey, "1");
    setSeen((s) => ({ ...s, [key]: true }));
  };

  useEffect(() => {
    getPublisherSummary()
      .then(setData)
      .catch((err) => setError(friendlyError(err, "Couldn't load your dashboard.")));
    getMyPublisher().then(setProfile).catch(() => {});
  }, []);

  const header = (
    <div className="anim-fade-up mb-2 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Publisher dashboard</h1>
        {data && (
          <p className={`text-sm ${muted}`}>
            Vaasi keeps {Number(data.commission_percent)}% of each sale; the rest is yours.
          </p>
        )}
      </div>
      <Link href="/publisher/books/new" className={btnPrimary}>
        <IconPlus /> Add a book
      </Link>
    </div>
  );

  if (error) return <div className="space-y-4">{header}<Alert>{error}</Alert></div>;
  if (!data)
    return (
      <div className="space-y-4" aria-busy="true">
        {header}
        <Skeleton className="h-36" />
        <div className="grid gap-4 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}</div>
      </div>
    );

  const b = data.books;
  const total = b.draft + b.pending + b.approved + b.rejected;
  const statuses = [
    { key: "approved", label: "Live / approved", value: b.approved, color: "bg-emerald-500" },
    { key: "pending", label: "In review", value: b.pending, color: "bg-amber-500" },
    { key: "rejected", label: "Changes requested", value: b.rejected, color: "bg-red-500" },
    { key: "draft", label: "Drafts", value: b.draft, color: "bg-zinc-400" },
  ];
  const lifetime = Number(data.lifetime_net) || 0;
  const paidOut = Number(data.paid_out) || 0;
  const paidPct = lifetime > 0 ? Math.min(100, Math.round((paidOut / lifetime) * 100)) : 0;

  // "Get set up" checklist for new publishers (goal gradient).
  const setup = [
    { done: Boolean(profile?.payout_details), text: "Add payout details so we can pay you", href: "/publisher/profile" },
    { done: Boolean(profile?.bio && profile?.logo), text: "Add a logo and a short bio", href: "/publisher/profile" },
    { done: total > 0, text: "Add your first book", href: "/publisher/books/new" },
    { done: b.pending + b.approved > 0, text: "Send a book for review", href: "/publisher/books?status=draft" },
    { done: b.approved > 0, text: "Get your first book approved", href: "/publisher/books" },
  ];
  const setupDone = setup.filter((s) => s.done).length;
  const showSetup = profile !== null && setupDone < setup.length && !seen.setup;

  return (
    <div className="space-y-4">
      {header}

      {data.sales_count > 0 && !seen.sale ? (
        <Celebrate
          title="Your first sale!"
          text="A reader bought one of your books. Your share is in your balance and is paid out with the next payout."
          cta={<Link href="/publisher/earnings" className="text-sm font-medium text-emerald-900 underline dark:text-emerald-200">See earnings</Link>}
          onClose={() => dismiss("sale", SEEN_SALE)}
        />
      ) : b.approved > 0 && !seen.live ? (
        <Celebrate
          title="You're live!"
          text="Your book was approved and is on sale in the Vaasi store."
          cta={profile && <Link href={`/publishers/${profile.slug}`} className="text-sm font-medium text-emerald-900 underline dark:text-emerald-200">View your public page</Link>}
          onClose={() => dismiss("live", SEEN_LIVE)}
        />
      ) : null}

      {showSetup && (
        <section aria-labelledby="pub-setup" className={`${card} anim-fade-up p-5`}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 id="pub-setup" className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
              Get set up · {setupDone} of {setup.length} done
            </h2>
            <button type="button" className={`text-xs underline ${muted}`} onClick={() => dismiss("setup", SETUP_HIDDEN)}>
              Hide
            </button>
          </div>
          <Meter pct={(setupDone / setup.length) * 100} color="bg-emerald-500" thin label="Setup progress" />
          <ol className="mt-3 space-y-1 text-sm">
            {setup.map((s) => (
              <li key={s.text}>
                {s.done ? (
                  <span className={`flex min-h-9 items-center gap-2 ${muted}`}>
                    <IconCheck className="h-4 w-4 text-emerald-600" />
                    <span className="line-through">{s.text}</span>
                    <span className="sr-only">(done)</span>
                  </span>
                ) : (
                  <Link href={s.href} className="flex min-h-9 items-center gap-2 font-medium text-zinc-900 hover:underline dark:text-zinc-100">
                    <span aria-hidden="true" className="h-4 w-4 rounded-full border-2 border-zinc-300 dark:border-zinc-600" />
                    {s.text} →
                  </Link>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Headline: what you're owed (Visual hierarchy), then the supporting numbers. */}
      <section aria-labelledby="pub-balance" className={`${card} anim-fade-up p-6`}>
        <h2 id="pub-balance" className={`text-sm font-medium ${muted}`}>Balance due to you</h2>
        <p className="mt-1 text-4xl font-bold tracking-tight text-zinc-900 tabular-nums dark:text-zinc-100 sm:text-5xl">
          {formatPriceExact(data.balance)}
        </p>
        <p className={`mt-1 text-xs ${muted}`}>
          Not yet paid out. {profile && !profile.payout_details && (
            <Link href="/publisher/profile" className="font-medium text-amber-700 underline dark:text-amber-400">Add payout details</Link>
          )}
        </p>
        <div className="mt-4 max-w-md">
          <div className="mb-1.5 flex justify-between text-sm text-zinc-600 dark:text-zinc-400">
            <span>Paid out so far</span>
            <span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">{formatPriceExact(paidOut)}</span> of{" "}
              {formatPriceExact(lifetime)} ({paidPct}%)
            </span>
          </div>
          <Meter pct={paidPct} color="bg-emerald-500" thin label="Share of lifetime earnings paid out" />
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard index={1} href="/publisher/earnings" label="Lifetime earnings" value={lifetime} format={formatPriceExact}
          hint="After commission" accent="bg-indigo-500" />
        <StatCard index={2} href="/publisher/reports" label="Copies sold" value={data.sales_count} accent="bg-amber-500" />
        <StatCard index={3} href="/publisher/books" label="Books" value={total}
          hint={b.pending ? `${b.pending} in review` : undefined} accent="bg-violet-500" />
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
                  className="group -mx-2 flex min-h-9 items-center gap-3 rounded-md px-2 py-1.5 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
                >
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${st.color}`} aria-hidden="true" />
                  <span className="flex-1 text-zinc-600 dark:text-zinc-400">{st.label}</span>
                  <span className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{st.value}</span>
                  <span aria-hidden="true" className="text-zinc-400 transition-transform duration-200 group-hover:translate-x-1">→</span>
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
          className="lg:col-span-2"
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
      </div>
    </div>
  );
}
