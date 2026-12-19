// Offline copies of purchased books: public API.
//
// How it fits together
//   * Files live in the Cache API (cache "vaasi-offline-v1") under synthetic URLs
//     /offline-media/{userId}/{bookId}/{kind}. The service worker (public/sw.js)
//     answers those URLs, including HTTP Range requests, so <audio>, <video> and
//     pdf.js play them like any streamed file.
//   * This page-side code does the downloading itself, with a fresh media ticket,
//     so the service worker never sees a credential.
//   * Metadata (versions, sizes, when access was last confirmed) and the per-user
//     manifest live in IndexedDB (lib/offlineStore.ts); pure rules are in
//     lib/offlineLogic.ts.
//   * Entitlement: verifyEntitlements() asks the server what the user may read and
//     removes copies of refunded books; offline, a copy is only served if access
//     was confirmed within 14 days.

import {
  getMediaTicket,
  getOfflineManifest,
  isOffline,
  mediaUrlWithTicket,
  replayWrite,
} from "./api";
import { track } from "./analytics";
import { flushQueue } from "./outbox";
import {
  OFFLINE_CACHE,
  accessState,
  checkSizeCap,
  diffEntitlements,
  offlineMediaPath,
  totalBytes,
} from "./offlineLogic";
import type { DownloadRecord, ManifestItem, OfflineKind, OfflineManifest } from "./offlineLogic";
import {
  clearEverything,
  clearUser,
  deleteDownloadRecord,
  getManifest,
  listDownloadRecords,
  putDownload,
  putManifest,
} from "./offlineStore";
import { forgetPersistedUser, getPersistedUserId, getSessionUserId, setSessionUserId } from "./session";

// ---- State (for useSyncExternalStore, see lib/useOffline.ts) ------------------

export interface DownloadProgress {
  bookId: number;
  kind: OfflineKind;
  loaded: number;
  /** 0 when the size is unknown. */
  total: number;
}

export interface OfflineState {
  /** IndexedDB, the Cache API and service workers all exist here. */
  supported: boolean;
  /** Records loaded from disk for the current user. */
  ready: boolean;
  /** false = the server doesn't offer offline manifests; null = not known yet. */
  available: boolean | null;
  records: DownloadRecord[];
  /** Downloads running right now, by "bookId:kind". */
  active: Record<string, DownloadProgress>;
}

let state: OfflineState = { supported: false, ready: false, available: null, records: [], active: {} };
const listeners = new Set<() => void>();

function setState(patch: Partial<OfflineState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function subscribeOffline(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function getOfflineState(): OfflineState {
  return state;
}
const SERVER_STATE: OfflineState = { supported: false, ready: false, available: null, records: [], active: {} };
export function getServerOfflineState(): OfflineState {
  return SERVER_STATE;
}

export const progressKey = (bookId: number, kind: OfflineKind) => `${bookId}:${kind}`;

/** The browser can store and serve offline copies. */
export function offlineSupported(): boolean {
  return (
    typeof indexedDB !== "undefined" &&
    typeof caches !== "undefined" &&
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator
  );
}

// ---- Errors -------------------------------------------------------------------

export class OfflineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OfflineError";
  }
}

function isQuotaError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === "QuotaExceededError" || /quota/i.test(err.message))
  );
}

// ---- Session hooks (called by lib/auth.tsx) ------------------------------------

async function loadRecords(userId: number): Promise<void> {
  const records = await listDownloadRecords(userId);
  if (getSessionUserId() === userId) setState({ supported: offlineSupported(), ready: true, records });
}

/**
 * The user is known (login, or app start with a saved session): adopt them. If
 * the device holds data for a DIFFERENT user, that is wiped first.
 */
export async function onSignedIn(userId: number): Promise<void> {
  const previous = getPersistedUserId();
  if (previous !== null && previous !== userId) await purgeUser(previous);
  setSessionUserId(userId);
  setState({ supported: offlineSupported(), ready: false, records: [], active: {} });
  await loadRecords(userId);
}

/** Logout: send what we can, then remove every trace of the user's offline data. */
export async function onSignedOut(): Promise<void> {
  const userId = getSessionUserId() ?? getPersistedUserId();
  for (const c of controllers.values()) c.abort();
  if (userId !== null) await purgeUser(userId);
  setSessionUserId(null);
  forgetPersistedUser();
  setState({ ready: true, available: null, records: [], active: {} });
}

/** The session ended on its own (expired token): stop serving local copies but
 *  keep them, so signing back in as the same person needs no re-download. */
export function onSessionSuspended(): void {
  setSessionUserId(null);
  setState({ ready: true, records: [], active: {} });
}

// ---- Reading what is stored -----------------------------------------------------

export function getRecord(bookId: number, kind: OfflineKind): DownloadRecord | undefined {
  return state.records.find((r) => r.bookId === bookId && r.kind === kind);
}

/** True when a local copy of this medium (any medium when `kind` is omitted) exists. */
export function isAvailableOffline(bookId: number, kind?: OfflineKind): boolean {
  return state.records.some((r) => r.bookId === bookId && (kind === undefined || r.kind === kind));
}

export async function listDownloads(): Promise<DownloadRecord[]> {
  const userId = getSessionUserId();
  return userId === null ? [] : listDownloadRecords(userId);
}

export async function getStoredManifest(): Promise<OfflineManifest | null> {
  const userId = getSessionUserId() ?? getPersistedUserId();
  if (userId === null) return null;
  return (await getManifest(userId))?.manifest ?? null;
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const est = await navigator.storage?.estimate?.();
    if (!est || est.quota === undefined) return null;
    return { usage: est.usage ?? 0, quota: est.quota };
  } catch {
    return null;
  }
}

/**
 * The URL to play a local copy from, or null when the network copy should be
 * used: no copy, no service worker controlling the page yet, a newer file on the
 * server (online), the file vanished from the cache, or - offline - access not
 * confirmed within 14 days (`reason` then says "reconnect").
 */
export async function localMediaUrl(
  bookId: number,
  kind: OfflineKind
): Promise<{ url: string | null; reason?: "reconnect" }> {
  const userId = getSessionUserId();
  if (userId === null || !offlineSupported() || !state.ready) return { url: null };
  const record = getRecord(bookId, kind);
  if (!record) return { url: null };
  const online = !isOffline();
  if (accessState(record, Date.now(), online) === "reconnect") return { url: null, reason: "reconnect" };
  if (record.stale && online) return { url: null };
  if (!navigator.serviceWorker.controller) return { url: null };
  const path = offlineMediaPath(userId, bookId, kind);
  try {
    const cache = await caches.open(OFFLINE_CACHE);
    if (!(await cache.match(path))) {
      // The browser evicted the file: forget the stale record.
      await dropRecord(record);
      return { url: null };
    }
  } catch {
    return { url: null };
  }
  return { url: path };
}

/** A local copy failed to play: forget it so the network copy is used. */
export async function reportLocalFailure(bookId: number, kind: OfflineKind): Promise<void> {
  const record = getRecord(bookId, kind);
  if (record) await removeDownload(bookId, kind);
}

// ---- Downloading ----------------------------------------------------------------

const controllers = new Map<string, AbortController>();
let chain: Promise<unknown> = Promise.resolve();
let persistAsked = false;

async function ensureManifestItem(bookId: number): Promise<ManifestItem> {
  const userId = getSessionUserId()!;
  let manifest = (await getManifest(userId))?.manifest;
  let item = manifest?.items.find((i) => i.book_id === bookId);
  if (!item && !isOffline()) {
    const fresh = await getOfflineManifest();
    if (fresh) {
      await putManifest(userId, fresh);
      manifest = fresh;
      item = fresh.items.find((i) => i.book_id === bookId);
    }
  }
  if (!item) throw new OfflineError("This book isn't available for offline use.");
  return item;
}

async function dropRecord(record: DownloadRecord): Promise<void> {
  try {
    const cache = await caches.open(OFFLINE_CACHE);
    await cache.delete(offlineMediaPath(record.userId, record.bookId, record.kind));
  } catch {
    /* nothing stored */
  }
  await deleteDownloadRecord(record.userId, record.bookId, record.kind);
  if (getSessionUserId() === record.userId) {
    setState({ records: state.records.filter((r) => !(r.bookId === record.bookId && r.kind === record.kind)) });
  }
}

/** A stream that counts bytes as they pass and reports them. */
function countingStream(
  source: ReadableStream<Uint8Array>,
  onBytes: (loaded: number) => void,
  guard: (loaded: number) => void
): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  let loaded = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }
        loaded += value.byteLength;
        guard(loaded);
        onBytes(loaded);
        controller.enqueue(value);
      } catch (err) {
        controller.error(err);
        reader.cancel().catch(() => {});
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

async function fetchMedia(bookId: number, kind: OfflineKind, signal: AbortSignal): Promise<Response> {
  const { ticket } = await getMediaTicket(bookId, kind);
  const attempt = (sameOrigin: boolean) =>
    fetch(mediaUrlWithTicket(bookId, kind, ticket, { sameOrigin }), { signal, credentials: "omit" });
  let res: Response;
  try {
    res = await attempt(false);
  } catch (err) {
    if (signal.aborted) throw err;
    // A dedicated media origin without CORS for this site: use the proxied path.
    res = await attempt(true);
  }
  if (!res.ok) {
    throw new OfflineError(
      res.status === 403 || res.status === 401 || res.status === 404
        ? "You don't have a downloadable file for this item."
        : `The download failed (${res.status}). Please try again.`
    );
  }
  return res;
}

async function downloadOne(
  book: { id: number; title: string },
  kind: OfflineKind,
  onProgress: ((p: DownloadProgress) => void) | undefined,
  signal: AbortSignal
): Promise<void> {
  const userId = getSessionUserId();
  if (userId === null) throw new OfflineError("Sign in to save books for offline use.");
  if (!offlineSupported()) throw new OfflineError("This browser can't save books for offline use.");
  if (isOffline()) throw new OfflineError("Connect to the internet to download.");
  if (!navigator.serviceWorker.controller) {
    // First visit after the worker installed: it takes control on the next load.
    await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 4000))]);
    if (!navigator.serviceWorker.controller) {
      throw new OfflineError("Offline mode is still starting. Reload the page and try again.");
    }
  }

  const item = await ensureManifestItem(book.id);
  const info = item.kinds.find((k) => k.kind === kind);
  if (!info) {
    throw new OfflineError(
      kind === "video" && item.external_video
        ? "Videos hosted on other sites (like YouTube) need internet."
        : "This file isn't available for offline use."
    );
  }

  const all = await listDownloadRecords();
  const existing = all.find((r) => r.userId === userId && r.bookId === book.id && r.kind === kind);
  const others = totalBytes(all) - (existing?.size ?? 0);
  const cap = checkSizeCap(others, info.size ?? 0);
  if (!cap.ok) throw new OfflineError(cap.message);

  if (!persistAsked) {
    persistAsked = true;
    try {
      await navigator.storage?.persist?.();
    } catch {
      /* best effort */
    }
  }

  const path = offlineMediaPath(userId, book.id, kind);
  const key = progressKey(book.id, kind);
  const cache = await caches.open(OFFLINE_CACHE);
  let lastEmit = 0;
  let total = info.size ?? 0;
  const emit = (loaded: number, force = false) => {
    const now = Date.now();
    if (!force && now - lastEmit < 200) return;
    lastEmit = now;
    const p: DownloadProgress = { bookId: book.id, kind, loaded, total };
    setState({ active: { ...state.active, [key]: p } });
    onProgress?.(p);
  };
  emit(0, true);

  let loaded = 0;
  try {
    const res = await fetchMedia(book.id, kind, signal);
    const header = Number(res.headers.get("Content-Length"));
    if (!total && header > 0) total = header;
    const headers = new Headers();
    const type = res.headers.get("Content-Type");
    if (type) headers.set("Content-Type", type);
    if (!res.body || typeof ReadableStream === "undefined") {
      const blob = await res.blob(); // no streaming here: whole file in memory
      loaded = blob.size;
      await cache.put(path, new Response(blob, { headers }));
    } else {
      const guard = (n: number) => {
        // A known size was checked against the cap up front; otherwise watch as we go.
        if (info.size) return;
        const c = checkSizeCap(others, n);
        if (!c.ok) throw new OfflineError(c.message);
      };
      const stream = countingStream(
        res.body,
        (n) => {
          loaded = n;
          emit(n);
        },
        guard
      );
      await cache.put(path, new Response(stream, { headers }));
    }
    if (info.size && loaded !== info.size) {
      throw new OfflineError("The file didn't download completely. Please try again.");
    }
  } catch (err) {
    await cache.delete(path).catch(() => {});
    if (signal.aborted) throw new OfflineError("Download cancelled.");
    if (isQuotaError(err)) {
      throw new OfflineError("Your device is out of storage space. Free some up and try again.");
    }
    if (err instanceof OfflineError) throw err;
    throw new OfflineError("The download was interrupted. Check your connection and try again.");
  } finally {
    const { [key]: _gone, ...rest } = state.active;
    void _gone;
    setState({ active: rest });
  }

  const now = Date.now();
  const record: DownloadRecord = {
    userId,
    bookId: book.id,
    kind,
    version: info.version,
    size: loaded,
    downloadedAt: now,
    lastVerifiedAt: now,
    stale: false,
    title: book.title,
  };
  await putDownload(record);
  if (getSessionUserId() === userId) {
    setState({
      records: [...state.records.filter((r) => !(r.bookId === book.id && r.kind === kind)), record],
    });
  }
  track("download_offline", { book: book.id, kind });
  void warmReaderAssets(book.id, kind);
}

/**
 * Download the given media of a book for offline use, one file at a time (calls
 * queue up behind each other). Rejects with an OfflineError whose message is fit
 * to show the user.
 */
export function downloadBook(
  book: { id: number; title: string },
  kinds: OfflineKind[],
  onProgress?: (p: DownloadProgress) => void
): Promise<void> {
  const run = async () => {
    for (const kind of kinds) {
      const ctrl = new AbortController();
      controllers.set(progressKey(book.id, kind), ctrl);
      try {
        await downloadOne(book, kind, onProgress, ctrl.signal);
      } finally {
        controllers.delete(progressKey(book.id, kind));
      }
    }
  };
  const result = chain.then(run, run);
  chain = result.catch(() => {});
  return result;
}

/** Stop a running download (or all of a book's, when `kind` is omitted). */
export function cancelDownload(bookId: number, kind?: OfflineKind): void {
  for (const [key, ctrl] of controllers) {
    const [id, k] = key.split(":");
    if (Number(id) === bookId && (kind === undefined || k === kind)) ctrl.abort();
  }
}

export async function removeDownload(bookId: number, kind?: OfflineKind): Promise<void> {
  const userId = getSessionUserId();
  if (userId === null) return;
  const records = (await listDownloadRecords(userId)).filter(
    (r) => r.bookId === bookId && (kind === undefined || r.kind === kind)
  );
  for (const r of records) await dropRecord(r);
}

// ---- Purging ----------------------------------------------------------------------

async function deleteCachedFor(userId: number | null): Promise<void> {
  try {
    if (userId === null) {
      await caches.delete(OFFLINE_CACHE);
      return;
    }
    const cache = await caches.open(OFFLINE_CACHE);
    const prefix = `/offline-media/${userId}/`;
    for (const req of await cache.keys()) {
      if (new URL(req.url).pathname.startsWith(prefix)) await cache.delete(req);
    }
  } catch {
    /* no Cache API */
  }
}

/** Remove every file, record, manifest and queued write that belongs to one user. */
export async function purgeUser(userId: number): Promise<void> {
  await deleteCachedFor(userId);
  await clearUser(userId);
  if (getSessionUserId() === userId) setState({ records: [] });
}

/** Remove all offline data for everybody. */
export async function purgeAll(): Promise<void> {
  await deleteCachedFor(null);
  await clearEverything();
  setState({ records: [], active: {} });
}

// ---- Entitlement ---------------------------------------------------------------------

let verifying: Promise<void> | null = null;

/**
 * Ask the server what this user may read and reconcile the device with it: copies
 * of books they no longer have access to (refunds) are deleted, files that changed
 * on the server are flagged stale, the rest get a fresh lastVerifiedAt. Silent when
 * offline or when the server has no manifest endpoint.
 */
export function verifyEntitlements(): Promise<void> {
  if (verifying) return verifying;
  verifying = (async () => {
    const userId = getSessionUserId();
    if (userId === null || isOffline() || !offlineSupported()) return;
    let manifest: OfflineManifest | null;
    try {
      manifest = await getOfflineManifest();
    } catch {
      return; // transient: try again next start
    }
    if (manifest === null) {
      setState({ available: false });
      return;
    }
    if (getSessionUserId() !== userId) return;
    await putManifest(userId, manifest);
    const records = await listDownloadRecords(userId);
    const diff = diffEntitlements(records, manifest.items);
    const now = Date.now();
    const titleOf = (id: number) => manifest.items.find((i) => i.book_id === id)?.title;
    for (const r of diff.remove) await dropRecord(r);
    for (const r of diff.stale) {
      await putDownload({ ...r, stale: true, lastVerifiedAt: now, title: titleOf(r.bookId) ?? r.title });
    }
    for (const r of diff.keep) {
      await putDownload({ ...r, stale: false, lastVerifiedAt: now, title: titleOf(r.bookId) ?? r.title });
    }
    if (getSessionUserId() === userId) {
      setState({ available: true, records: await listDownloadRecords(userId) });
    }
  })().finally(() => {
    verifying = null;
  });
  return verifying;
}

// ---- Outbox ---------------------------------------------------------------------------

/** Replay writes queued while offline. Resolves with how many were delivered. */
export function flushOutbox(): Promise<number> {
  if (isOffline()) return Promise.resolve(0);
  return flushQueue(replayWrite);
}

// ---- Reader assets ----------------------------------------------------------------------

/**
 * Best effort: fetch the reader page and its scripts once while online so the
 * service worker keeps them, letting a downloaded book open with no connection.
 * (Production only: in dev the worker keeps no assets.)
 */
async function warmReaderAssets(bookId: number, kind: OfflineKind): Promise<void> {
  if (process.env.NODE_ENV !== "production") return;
  try {
    const route = kind === "pdf" ? "read" : kind === "audio" ? "listen" : "watch";
    const pages = [`/${route}/${bookId}`, "/offline", "/library"];
    const assets = new Set<string>();
    if (kind === "pdf") {
      assets.add(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString());
    }
    for (const page of pages) {
      const res = await fetch(page, { headers: { Accept: "text/html" } });
      if (!res.ok) continue;
      const html = await res.text();
      for (const m of html.matchAll(/\/_next\/static\/[^"'\\\s)]+\.(?:js|css)/g)) assets.add(m[0]);
    }
    await Promise.all([...assets].map((a) => fetch(a).then((r) => r.arrayBuffer()).catch(() => {})));
  } catch {
    /* warming is optional */
  }
}
