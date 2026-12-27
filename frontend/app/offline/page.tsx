"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { purgeUser, removeDownload, storageEstimate } from "@/lib/offline";
import { MAX_OFFLINE_BYTES, formatBytes, totalBytes } from "@/lib/offlineLogic";
import { useOfflineState } from "@/lib/useOffline";
import { getSessionUserId } from "@/lib/session";
import ProtectedRoute from "@/components/ProtectedRoute";
import Container from "@/components/Container";
import { PageHeader } from "@/components/PageKit";
import { GlowPage, surface } from "@/components/PageShell";
import ProgressBar from "@/components/ProgressBar";
import { Alert, Badge, btnDanger, btnSecondary, muted } from "@/components/ui";

const KIND_LABEL = { pdf: "📖 PDF", audio: "🎧 Audiobook", video: "🎬 Video" } as const;
const READER = { pdf: "read", audio: "listen", video: "watch" } as const;

function Downloads() {
  const { supported, records, active } = useOfflineState();
  const [estimate, setEstimate] = useState<{ usage: number; quota: number } | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);

  // Refresh the browser's used/quota numbers whenever the set of downloads changes.
  useEffect(() => {
    let cancelled = false;
    storageEstimate().then((e) => {
      if (!cancelled) setEstimate(e);
    });
    return () => {
      cancelled = true;
    };
  }, [records]);

  const used = totalBytes(records);
  const sorted = [...records].sort((a, b) => (a.title ?? "").localeCompare(b.title ?? "") || a.kind.localeCompare(b.kind));
  const running = Object.values(active);

  async function removeAll() {
    const userId = getSessionUserId();
    if (userId !== null) await purgeUser(userId);
    setConfirmAll(false);
  }

  if (!supported) {
    return (
      <div className="anim-fade-up">
        <Alert kind="info">
          This browser can&apos;t save books for offline use. Try a recent version of Chrome, Edge, Firefox
          or Safari.
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className={`${surface} anim-fade-up space-y-3 p-5`} aria-labelledby="storage-heading">
        <h2 id="storage-heading" className="font-semibold text-zinc-900 dark:text-zinc-100">
          Storage
        </h2>
        <ProgressBar
          percent={(used / MAX_OFFLINE_BYTES) * 100}
          label="Offline copies compared with the 500 MB limit"
        />
        <p className="text-sm text-zinc-700 dark:text-zinc-300">
          {formatBytes(used)} of {formatBytes(MAX_OFFLINE_BYTES)} used by your offline books.
        </p>
        {estimate && (
          <p className={`text-xs ${muted}`}>
            This browser is using {formatBytes(estimate.usage)} of {formatBytes(estimate.quota)} available
            for this site.
          </p>
        )}
      </section>

      {running.length > 0 && (
        <div className="anim-fade-up">
          <Alert kind="info">
            Downloading {running.length} file{running.length === 1 ? "" : "s"}…
          </Alert>
        </div>
      )}

      {sorted.length === 0 ? (
        <div className={`${surface} anim-fade-up p-10 text-center`} style={{ animationDelay: "60ms" }}>
          <div
            aria-hidden="true"
            className="anim-pop mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-violet-100 text-xl dark:bg-violet-500/15"
          >
            ☁️
          </div>
          <p className="text-zinc-700 dark:text-zinc-300">Nothing is saved for offline yet.</p>
          <p className={`mt-1 text-sm ${muted}`}>
            Open a book you own and choose &ldquo;Download for offline&rdquo;.
          </p>
          <Link href="/library" className={`${btnSecondary} mt-4`}>
            Go to my library
          </Link>
        </div>
      ) : (
        <section
          aria-labelledby="downloads-heading"
          className={`${surface} anim-fade-up overflow-hidden`}
          style={{ animationDelay: "60ms" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-5">
            <h2 id="downloads-heading" className="font-semibold text-zinc-900 dark:text-zinc-100">
              Saved on this device
            </h2>
            {confirmAll ? (
              <span className="flex items-center gap-2 text-sm">
                Remove everything?
                <button type="button" className={btnDanger} onClick={removeAll}>
                  Yes, remove all
                </button>
                <button type="button" className={btnSecondary} onClick={() => setConfirmAll(false)}>
                  Keep
                </button>
              </span>
            ) : (
              <button type="button" className={btnSecondary} onClick={() => setConfirmAll(true)}>
                Remove all
              </button>
            )}
          </div>
          <ul className="divide-y divide-zinc-200/80 border-t border-zinc-200/80 dark:divide-white/10 dark:border-white/10">
            {sorted.map((r) => (
              <li
                key={`${r.bookId}:${r.kind}`}
                className="flex flex-wrap items-center gap-3 px-5 py-3 transition-colors hover:bg-zinc-50/70 dark:hover:bg-white/[0.03]"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {r.title ?? `Book ${r.bookId}`}
                  </p>
                  <p className={`text-xs ${muted}`}>
                    {KIND_LABEL[r.kind]} · {formatBytes(r.size)}
                  </p>
                </div>
                {r.stale && <Badge tone="amber">Update available</Badge>}
                <Link href={`/${READER[r.kind]}/${r.bookId}`} className={btnSecondary}>
                  Open
                </Link>
                <button
                  type="button"
                  className={btnSecondary}
                  onClick={() => removeDownload(r.bookId, r.kind)}
                  aria-label={`Remove ${r.title ?? "book"} (${KIND_LABEL[r.kind]}) from this device`}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section
        className={`${surface} anim-fade-up space-y-2 p-5 text-sm`}
        style={{ animationDelay: "120ms" }}
        aria-labelledby="notes-heading"
      >
        <h2 id="notes-heading" className="font-semibold text-zinc-900 dark:text-zinc-100">
          Good to know
        </h2>
        <ul className={`list-disc space-y-1 pl-5 ${muted}`}>
          <li>
            Your browser decides how long saved files stay. It can clear them when the device runs low on
            space, and Safari on iPhone and iPad may clear them if you don&apos;t use the site for about a
            week. If that happens, just download again.
          </li>
          <li>
            Videos hosted on other sites, such as YouTube, can&apos;t be saved and always need internet.
          </li>
          <li>
            Saved books are only for you. We re-check your access whenever you&apos;re online; if you
            haven&apos;t been online for 14 days, reconnect once to keep using them. They&apos;re removed
            from this device when you log out.
          </li>
        </ul>
      </section>
    </div>
  );
}

export default function OfflinePage() {
  return (
    <ProtectedRoute>
      <GlowPage>
        <Container>
          <PageHeader title="Offline library" subtitle="Books saved on this device, available without internet." />
          <Downloads />
        </Container>
      </GlowPage>
    </ProtectedRoute>
  );
}
