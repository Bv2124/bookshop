"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { cancelDownload, downloadBook, getStoredManifest, OfflineError, removeDownload } from "@/lib/offline";
import { formatBytes } from "@/lib/offlineLogic";
import type { OfflineKind } from "@/lib/offlineLogic";
import { useBookOffline } from "@/lib/useOffline";
import { useOnline } from "@/lib/network";
import type { Book } from "@/lib/types";
import ProgressBar from "./ProgressBar";
import { Badge, btnSecondary, card, muted } from "./ui";

const LABEL: Record<OfflineKind, { icon: string; name: string }> = {
  pdf: { icon: "📖", name: "PDF" },
  audio: { icon: "🎧", name: "Audiobook" },
  video: { icon: "🎬", name: "Video" },
};

/**
 * "Save for offline" controls on a book the user owns: per medium, Download for
 * offline -> progress with Cancel -> Available offline with Remove. Renders nothing
 * where the browser or the server can't do offline copies.
 */
export default function OfflineToggle({ book }: { book: Book }) {
  const { supported, available, records, active } = useBookOffline(book.id);
  const online = useOnline();
  const [sizes, setSizes] = useState<Partial<Record<OfflineKind, number | null>>>({});
  const [errors, setErrors] = useState<Partial<Record<OfflineKind, string>>>({});

  // Sizes the server announced, shown before the download starts.
  useEffect(() => {
    let cancelled = false;
    getStoredManifest().then((m) => {
      if (cancelled || !m) return;
      const item = m.items.find((i) => i.book_id === book.id);
      if (!item) return;
      setSizes(Object.fromEntries(item.kinds.map((k) => [k.kind, k.size])));
    });
    return () => {
      cancelled = true;
    };
  }, [book.id, records]);

  const externalVideo = book.has_video && Boolean(book.video_url);
  const kinds: OfflineKind[] = [
    ...(book.has_pdf ? (["pdf"] as const) : []),
    ...(book.has_audio ? (["audio"] as const) : []),
    ...(book.has_video && !externalVideo ? (["video"] as const) : []),
  ];
  if (!supported) return null;
  if (!book.is_owned || available === false || (kinds.length === 0 && !externalVideo)) return null;

  async function start(kind: OfflineKind) {
    setErrors((e) => ({ ...e, [kind]: undefined }));
    try {
      await downloadBook({ id: book.id, title: book.title }, [kind]);
    } catch (err) {
      const message =
        err instanceof OfflineError ? err.message : "The download failed. Please try again.";
      if (message !== "Download cancelled.") setErrors((e) => ({ ...e, [kind]: message }));
    }
  }

  return (
    <section aria-labelledby={`offline-${book.id}`} className={`${card} space-y-3 p-4`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={`offline-${book.id}`} className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Save for offline
        </h2>
        <Link href="/offline" className="text-xs text-zinc-500 underline underline-offset-2 dark:text-zinc-400">
          Manage downloads
        </Link>
      </div>

      <ul className="space-y-3">
        {kinds.map((kind) => {
          const record = records[kind];
          const progress = active[kind];
          const size = record?.size ?? sizes[kind] ?? null;
          const pct = progress && progress.total > 0 ? (progress.loaded / progress.total) * 100 : 0;
          const error = errors[kind];
          return (
            <li key={kind} className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-zinc-800 dark:text-zinc-200">
                  <span aria-hidden="true">{LABEL[kind].icon}</span> {LABEL[kind].name}
                  {size ? <span className={`ml-1 text-xs ${muted}`}>· {formatBytes(size)}</span> : null}
                </span>
                {record && !progress && (
                  <Badge tone={record.stale ? "amber" : "green"}>
                    {record.stale ? "Update available" : "Available offline"}
                  </Badge>
                )}
                <span className="ml-auto flex gap-2">
                  {progress ? (
                    <button type="button" className={btnSecondary} onClick={() => cancelDownload(book.id, kind)}>
                      Cancel
                    </button>
                  ) : (
                    <>
                      {(!record || record.stale) && (
                        <button
                          type="button"
                          className={btnSecondary}
                          disabled={!online}
                          title={online ? undefined : "Connect to the internet to download"}
                          onClick={() => start(kind)}
                        >
                          {record?.stale ? "Update download" : "Download for offline"}
                        </button>
                      )}
                      {record && (
                        <button type="button" className={btnSecondary} onClick={() => removeDownload(book.id, kind)}>
                          Remove
                        </button>
                      )}
                    </>
                  )}
                </span>
              </div>
              {progress && (
                <ProgressBar percent={pct} label={`Downloading ${LABEL[kind].name} for offline use`} />
              )}
              {error && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {error}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      {externalVideo && (
        <p className={`text-xs ${muted}`}>
          <span aria-hidden="true">🎬</span> The video is hosted on another site (such as YouTube), so it
          needs internet.
        </p>
      )}
    </section>
  );
}
