"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { getSystemStatus } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import type { SystemCheck, SystemCheckStatus, SystemStatus } from "@/lib/types";
import EmailPanel from "@/components/admin/setup/EmailPanel";
import PublisherQueue from "@/components/admin/setup/PublisherQueue";
import SubmissionQueue from "@/components/admin/setup/SubmissionQueue";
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
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">System setup</h1>
        <p className={`text-sm ${muted}`}>
          Everything the site needs to run, and everything waiting on you, in one place.
        </p>
      </div>

      {error && <Alert>{error}</Alert>}

      {/* At-a-glance */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className={`${card} p-4`}>
          <p className={`text-xs uppercase tracking-wide ${muted}`}>System health</p>
          <p className="mt-1 text-2xl font-bold text-zinc-900 dark:text-zinc-100">
            {status ? (problems === 0 ? "All good" : `${problems} to fix`) : "…"}
          </p>
        </div>
        <a href="#queue-publishers" className={`${card} p-4 transition-colors hover:border-zinc-400`}>
          <p className={`text-xs uppercase tracking-wide ${muted}`}>Publisher applications</p>
          <p className="mt-1 text-2xl font-bold text-zinc-900 dark:text-zinc-100">{pendingPublishers ?? "…"}</p>
        </a>
        <a href="#queue-books" className={`${card} p-4 transition-colors hover:border-zinc-400`}>
          <p className={`text-xs uppercase tracking-wide ${muted}`}>Books to review</p>
          <p className="mt-1 text-2xl font-bold text-zinc-900 dark:text-zinc-100">{pendingBooks ?? "…"}</p>
        </a>
      </div>

      {/* Needs a decision */}
      <div className="space-y-8">
        <PublisherQueue onChanged={setPendingPublishers} />
        <SubmissionQueue onChanged={setPendingBooks} />
      </div>

      {/* Add content */}
      <section aria-labelledby="add-content">
        <h2 id="add-content" className="mb-2 text-lg font-semibold text-zinc-900 dark:text-zinc-100">Add content</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {ADD_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={`${card} block p-4 transition-colors hover:border-zinc-400`}>
              <p className="text-2xl" aria-hidden>{l.icon}</p>
              <p className="mt-1 font-semibold text-zinc-900 dark:text-zinc-100">{l.title}</p>
              <p className={`text-sm ${muted}`}>{l.text}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Configuration */}
      {!status && !error ? (
        <PageLoader />
      ) : (
        status && (
          <>
            <EmailPanel status={status} />
            <section aria-labelledby="health" className={`${card} p-5`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="health" className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Health checks</h2>
                <button className={btnSecondary} onClick={load}>Re-check</button>
              </div>
              <ul className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800">
                {status.checks.map((c) => <CheckRow key={c.id} c={c} />)}
              </ul>
              <p className={`mt-3 text-xs ${muted}`}>
                Settings live in the server&apos;s environment and are applied after a restart. Secrets are never shown here.
              </p>
            </section>
          </>
        )
      )}
    </div>
  );
}
