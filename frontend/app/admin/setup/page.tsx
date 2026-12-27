"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { getSystemStatus } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import type { SystemCheck, SystemCheckStatus, SystemStatus } from "@/lib/types";
import EmailPanel from "@/components/admin/setup/EmailPanel";
import PublisherQueue from "@/components/admin/setup/PublisherQueue";
import SubmissionQueue from "@/components/admin/setup/SubmissionQueue";
import { DashCard, PageHeader, StatCard } from "@/components/PageKit";
import { Alert, btnSecondary, card, muted, PageLoader } from "@/components/ui";

const ICON: Record<SystemCheckStatus, { symbol: string; label: string; cls: string }> = {
  ok: { symbol: "✓", label: "OK", cls: "bg-green-100 text-green-700 dark:bg-green-950/50 dark:text-green-300" },
  warn: { symbol: "!", label: "Needs attention", cls: "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300" },
  error: { symbol: "✕", label: "Problem", cls: "bg-red-100 text-red-600 dark:bg-red-950/50 dark:text-red-300" },
};

const ADD_LINKS = [
  { href: "/admin/books/new", icon: "➕", title: "Add books", text: "One book, many at once, or import from YouTube." },
  { href: "/admin/collections/new", icon: "🗂️", title: "New collection", text: "Bundle books into a themed shelf." },
  { href: "/admin/books", icon: "📚", title: "Manage catalogue", text: "Edit, publish or unpublish existing books." },
];

function CheckRow({ c }: { c: SystemCheck }) {
  const s = ICON[c.status];
  return (
    <li className="flex gap-3 py-3">
      <span
        aria-label={s.label}
        title={s.label}
        className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold ${s.cls}`}
      >
        {s.symbol}
      </span>
      <div className="min-w-0">
        <p className="font-medium text-zinc-900 dark:text-zinc-100">{c.label}</p>
        <p className={`text-sm ${muted}`}>{c.detail}</p>
        {c.fix && c.status !== "ok" && (
          <p className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">
            <span className="font-medium">Fix:</span> {c.fix}
          </p>
        )}
      </div>
    </li>
  );
}

export default function AdminSetupPage() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingPublishers, setPendingPublishers] = useState<number | null>(null);
  const [pendingBooks, setPendingBooks] = useState<number | null>(null);

  const load = useCallback(() => {
    getSystemStatus()
      .then((s) => {
        setStatus(s);
        setError(null);
      })
      .catch((err) => setError(friendlyError(err, "Couldn't load the system status.")));
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const problems = status?.checks.filter((c) => c.status !== "ok").length ?? 0;

  return (
    <div className="space-y-4">
      <PageHeader
        className="!mb-2"
        title="System setup"
        subtitle="Everything the site needs to run, and everything waiting on you, in one place."
      />

      {error && <Alert>{error}</Alert>}

      {/* At-a-glance */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div
          className={`${card} anim-fade-up h-full overflow-hidden p-5`}
        >
          <div
            className={`mb-3 h-1 w-10 rounded-full ${
              !status ? "bg-zinc-300 dark:bg-zinc-700" : problems === 0 ? "bg-emerald-500" : "bg-amber-500"
            }`}
          />
          <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">System health</p>
          <p className="mt-1 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            {status ? (problems === 0 ? "All good" : `${problems} to fix`) : "…"}
          </p>
        </div>
        <StatCard
          index={1}
          href="#queue-publishers"
          label="Publisher applications"
          value={pendingPublishers ?? 0}
          format={(n) => (pendingPublishers === null ? "…" : Math.round(n).toLocaleString("en-IN"))}
          accent="bg-sky-500"
        />
        <StatCard
          index={2}
          href="#queue-books"
          label="Books to review"
          value={pendingBooks ?? 0}
          format={(n) => (pendingBooks === null ? "…" : Math.round(n).toLocaleString("en-IN"))}
          accent="bg-orange-500"
        />
      </div>

      {/* Needs a decision */}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <PublisherQueue onChanged={setPendingPublishers} index={3} />
        <SubmissionQueue onChanged={setPendingBooks} index={4} />
      </div>

      {/* Add content */}
      <DashCard title="Add content" id="add-content" index={5}>
        <div className="grid gap-3 sm:grid-cols-3">
          {ADD_LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="group block rounded-lg border border-zinc-200 p-4 transition duration-300 hover:-translate-y-0.5 hover:border-zinc-300 hover:shadow-md dark:border-zinc-800 dark:hover:border-zinc-700"
            >
              <p className="text-2xl transition-transform duration-300 group-hover:scale-110" aria-hidden>{l.icon}</p>
              <p className="mt-1 font-semibold text-zinc-900 dark:text-zinc-100">{l.title}</p>
              <p className={`text-sm ${muted}`}>{l.text}</p>
            </Link>
          ))}
        </div>
      </DashCard>

      {/* Configuration */}
      {!status && !error ? (
        <PageLoader />
      ) : (
        status && (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <EmailPanel status={status} index={6} />
            <DashCard
              title="Health checks"
              id="health"
              index={7}
              meta={<button className={btnSecondary} onClick={load}>Re-check</button>}
            >
              <ul className="-mt-2 divide-y divide-zinc-100 dark:divide-zinc-800">
                {status.checks.map((c) => <CheckRow key={c.id} c={c} />)}
              </ul>
              <p className={`mt-3 text-xs ${muted}`}>
                Settings live in the server&apos;s environment and are applied after a restart. Secrets are never shown here.
              </p>
            </DashCard>
          </div>
        )
      )}
    </div>
  );
}
