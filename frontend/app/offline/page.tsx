"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { purgeUser, removeDownload, storageEstimate } from "@/lib/offline";
import { MAX_OFFLINE_BYTES, formatBytes, totalBytes } from "@/lib/offlineLogic";
import { useOfflineState } from "@/lib/useOffline";
import { getSessionUserId } from "@/lib/session";
import ProtectedRoute from "@/components/ProtectedRoute";
import Container from "@/components/Container";
import ProgressBar from "@/components/ProgressBar";
import { Alert, Badge, btnDanger, btnSecondary, card, muted } from "@/components/ui";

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
      <Alert kind="info">
        This browser can&apos;t save books for offline use. Try a recent version of Chrome, Edge, Firefox
        or Safari.
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <section className={`${card} space-y-3 p-5`} aria-labelledby="storage-heading">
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
        <Alert kind="info">
          Downloading {running.length} file{running.length === 1 ? "" : "s"}…
        </Alert>
      )}

      {sorted.length === 0 ? (
        <div className={`${card} p-10 text-center`}>
          <p className="text-zinc-700 dark:text-zinc-300">Nothing is saved for offline yet.</p>
          <p className={`mt-1 text-sm ${muted}`}>
            Open a book you own and choose &ldquo;Download for offline&rdquo;.
          </p>
          <Link href="/library" className={`${btnSecondary} mt-4`}>
            Go to my library
          </Link>
        </div>
      ) : (
        <section aria-labelledby="downloads-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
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
          <ul className="space-y-2">
            {sorted.map((r) => (
              <li key={`${r.bookId}:${r.kind}`} className={`${card} flex flex-wrap items-center gap-3 p-3`}>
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

      <section className={`${card} space-y-2 p-5 text-sm`} aria-labelledby="notes-heading">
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
      <Container className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Offline library</h1>
          <p className={`mt-1 text-sm ${muted}`}>Books saved on this device, available without internet.</p>
        </div>
        <Downloads />
      </Container>
    </ProtectedRoute>
  );
}
