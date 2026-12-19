// Pure rules behind the offline copies (no IndexedDB, Cache API or network), so
// they can be unit tested. lib/offline.ts wires them to the browser.

import type { MediaKind } from "./api";

export type OfflineKind = MediaKind;

/** Cache API cache holding the downloaded files. Must match OFFLINE_CACHE in public/sw.js. */
export const OFFLINE_CACHE = "vaasi-offline-v1";
/** Total of all downloaded files per device (all users). */
export const MAX_OFFLINE_BYTES = 500 * 1024 * 1024;
/** Offline, a local copy is only served if access was confirmed this recently. */
export const MAX_UNVERIFIED_MS = 14 * 24 * 60 * 60 * 1000;

/** One entry of GET /library/offline-manifest/. */
export interface ManifestKind {
  kind: OfflineKind;
  size: number | null;
  /** Changes whenever the file's content changes. */
  version: string;
  path: string;
}
export interface ManifestItem {
  book_id: number;
  title: string;
  cover_thumb?: string | null;
  updated_at?: string;
  kinds: ManifestKind[];
  external_video: boolean;
}
export interface OfflineManifest {
  generated_at: string;
  items: ManifestItem[];
}

export interface DownloadRecord {
  userId: number;
  bookId: number;
  kind: OfflineKind;
  version: string;
  size: number;
  downloadedAt: number;
  lastVerifiedAt: number;
  /** The server has a newer file: still playable, but offer a re-download. */
  stale?: boolean;
  /** For the storage manager, which lists downloads without the catalogue. */
  title?: string;
}

/** Synthetic same-origin URL a stored file is served from (by public/sw.js). */
export function offlineMediaPath(userId: number, bookId: number, kind: OfflineKind): string {
  return `/offline-media/${userId}/${bookId}/${kind}`;
}

export function downloadKey(userId: number, bookId: number, kind: OfflineKind): string {
  return `${userId}:${bookId}:${kind}`;
}

export interface EntitlementDiff {
  /** Access is gone (refund) or the file no longer exists: delete the local copy. */
  remove: DownloadRecord[];
  /** The server's file changed: keep it, flag it, offer a re-download. */
  stale: DownloadRecord[];
  /** Still entitled and current: refresh lastVerifiedAt. */
  keep: DownloadRecord[];
}

/** Compare what is stored on the device with what the server says the user may read. */
export function diffEntitlements(
  downloads: DownloadRecord[],
  manifestItems: ManifestItem[]
): EntitlementDiff {
  const byBook = new Map<number, ManifestItem>();
  for (const item of manifestItems) byBook.set(item.book_id, item);
  const out: EntitlementDiff = { remove: [], stale: [], keep: [] };
  for (const d of downloads) {
    const entry = byBook.get(d.bookId);
    const kind = entry?.kinds.find((k) => k.kind === d.kind);
    if (!entry || !kind) out.remove.push(d);
    else if (kind.version !== d.version) out.stale.push(d);
    else out.keep.push(d);
  }
  return out;
}

export type AccessState = "ok" | "reconnect";

/**
 * May this local copy be served right now? Online the periodic verification
 * keeps things honest, so a copy is always usable. Offline it is only usable if
 * access was last confirmed within MAX_UNVERIFIED_MS.
 */
export function accessState(
  record: Pick<DownloadRecord, "lastVerifiedAt">,
  now: number,
  online: boolean
): AccessState {
  if (online) return "ok";
  return now - record.lastVerifiedAt <= MAX_UNVERIFIED_MS ? "ok" : "reconnect";
}

export function totalBytes(downloads: Pick<DownloadRecord, "size">[]): number {
  return downloads.reduce((sum, d) => sum + (d.size || 0), 0);
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 MB";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export type SizeCheck = { ok: true } | { ok: false; message: string };

/** Refuse a download that would push the device total over the cap. */
export function checkSizeCap(
  currentTotal: number,
  incoming: number,
  cap: number = MAX_OFFLINE_BYTES
): SizeCheck {
  if (currentTotal + incoming <= cap) return { ok: true };
  const free = Math.max(0, cap - currentTotal);
  return {
    ok: false,
    message: `Not enough room for offline copies: the limit is ${formatBytes(cap)} and ${formatBytes(
      free
    )} is left. Remove a download and try again.`,
  };
}

// ---- Offline outbox ---------------------------------------------------------

export type OutboxKind =
  | "progress"
  | "bookmark-create"
  | "bookmark-delete"
  | "annotation-create"
  | "annotation-delete";

/** A write that could not reach the server because the device was offline. */
export interface OutboxItem {
  /** Assigned by the store (auto-increment): the replay order. */
  seq: number;
  userId: number;
  kind: OutboxKind;
  /** Writes sharing a key overwrite each other (last write wins). */
  key: string;
  method: "PUT" | "POST" | "DELETE";
  /** API path, e.g. /books/3/progress/. */
  path: string;
  body: Record<string, unknown> | null;
  /** Client time of the write (ms). */
  ts: number;
  /** For creates: the temporary id shown in the UI; a later delete of it cancels both. */
  ref?: string;
  /** For deletes of a queued create. */
  cancelsRef?: string;
}

/**
 * Reduce a queue to what actually needs sending, in replay order (seq):
 *  - progress for the same book: one write, newest field values win;
 *  - a delete of something created while offline cancels both;
 *  - identical deletes collapse.
 */
export function compactOutbox(items: OutboxItem[]): OutboxItem[] {
  const sorted = [...items].sort((a, b) => a.seq - b.seq);

  // 1. creates cancelled by a delete of their own temp id
  const cancelled = new Set(sorted.filter((i) => i.cancelsRef).map((i) => i.cancelsRef!));
  let rest = sorted.filter((i) => !i.cancelsRef && !(i.ref && cancelled.has(i.ref)));

  // 2. progress: merge per key in timestamp order, keep the latest slot
  const progress = new Map<string, OutboxItem[]>();
  for (const i of rest) {
    if (i.kind !== "progress") continue;
    const list = progress.get(i.key) ?? [];
    list.push(i);
    progress.set(i.key, list);
  }
  const merged = new Map<string, OutboxItem>();
  for (const [key, list] of progress) {
    const byTime = [...list].sort((a, b) => a.ts - b.ts || a.seq - b.seq);
    const last = byTime[byTime.length - 1];
    const body: Record<string, unknown> = {};
    for (const i of byTime) Object.assign(body, i.body ?? {});
    merged.set(key, { ...last, body });
  }
  rest = rest
    // keep only the slot of the winning write
    .filter((i) => i.kind !== "progress" || merged.get(i.key)!.seq === i.seq)
    .map((i) => (i.kind === "progress" ? merged.get(i.key)! : i));

  // 3. duplicate deletes
  const seenDelete = new Set<string>();
  rest = rest.filter((i) => {
    if (i.method !== "DELETE") return true;
    if (seenDelete.has(i.key)) return false;
    seenDelete.add(i.key);
    return true;
  });
  return rest.sort((a, b) => a.seq - b.seq);
}
