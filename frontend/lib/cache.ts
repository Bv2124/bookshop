// In-app stale-while-revalidate cache for API GETs.
//
// Every entry ("slot") lives under a key of the form `${path}|${token}`, so one
// user's data can never be served to another and `invalidate("/library/")` can
// match by path prefix. Slots are immutable objects that are replaced on change,
// which makes them safe to hand to useSyncExternalStore (see lib/useApiData.ts).
//
// Only PUBLIC catalogue reads (books, collections, publishers — fetched without a
// token) are also persisted to sessionStorage, so a reload on a flaky connection
// still paints instantly. Anything token-scoped stays in memory only.

/** Younger than this: served without touching the network. */
export const FRESH_MS = 60_000;
/** Older than this: not shown at all (a skeleton is better than very old data). */
export const STALE_MS = 10 * 60_000;
/** Persisted entries live longer: they only paint the first frame, then revalidate. */
const PERSIST_MAX_AGE_MS = 24 * 60 * 60_000;
const PERSIST_CAP_CHARS = 1_500_000; // ~1.5 MB (UTF-16 chars ≈ bytes for JSON)
const PERSIST_PREFIX = "vc1:";
const PERSIST_INDEX = "vc1:index";
/** After a mutation (or a manual reload) the browser's HTTP cache — which may hold
 *  a 30 s `max-age` copy — is bypassed for this long, so we never re-read the
 *  data we just changed. */
const BYPASS_HTTP_CACHE_MS = 35_000;

export interface Slot<T = unknown> {
  data: T | undefined;
  /** When `data` arrived (ms epoch). */
  at: number;
  /** Invalidated by a mutation: still shown, but must be refetched. */
  dirty: boolean;
  error: Error | null;
  /** A network request for this key is in flight. */
  refreshing: boolean;
}

type Fetcher = () => Promise<unknown>;

const slots = new Map<string, Slot>();
const listeners = new Map<string, Set<() => void>>();
const fetchers = new Map<string, Fetcher>();
const inflight = new Map<string, { id: number; promise: Promise<void> }>();
let requestSeq = 0;
let bypassUntil = 0;

// ---- HTTP-cache bypass ----------------------------------------------------

export function bypassHttpCache(): void {
  bypassUntil = Date.now() + BYPASS_HTTP_CACHE_MS;
}

export function shouldBypassHttpCache(): boolean {
  return Date.now() < bypassUntil;
}

// ---- Keys -----------------------------------------------------------------

export function cacheKey(path: string, token: string | null): string {
  return `${path}|${token ?? ""}`;
}

function pathOf(key: string): string {
  return key.slice(0, key.lastIndexOf("|"));
}

function isAnonymous(key: string): boolean {
  return key.endsWith("|");
}

/** Public catalogue endpoints that are safe to persist (when fetched anonymously). */
const PERSISTABLE =
  /^\/(books\/(\d+\/)?|collections\/(featured\/|[^/?]+\/)?|publishers\/([^/?]+\/)?)(\?.*)?$/;

export function isPersistablePath(path: string): boolean {
  return PERSISTABLE.test(path) && !path.startsWith("/collections/mine/");
}

// ---- sessionStorage persistence ------------------------------------------

interface IndexEntry {
  k: string;
  at: number;
  n: number;
}

function session(): Storage | null {
  try {
    return typeof window === "undefined" ? null : (window.sessionStorage ?? null);
  } catch {
    return null;
  }
}

function readIndex(s: Storage): IndexEntry[] {
  try {
    const raw = s.getItem(PERSIST_INDEX);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persist(key: string, data: unknown, at: number): void {
  if (!isAnonymous(key) || !isPersistablePath(pathOf(key))) return;
  const s = session();
  if (!s) return;
  try {
    const value = JSON.stringify({ at, data });
    if (value.length > PERSIST_CAP_CHARS / 2) return; // one entry may not eat the budget
    let index = readIndex(s).filter((e) => e.k !== key);
    let total = index.reduce((sum, e) => sum + e.n, 0) + value.length;
    index.sort((a, b) => a.at - b.at); // oldest first
    while (total > PERSIST_CAP_CHARS && index.length > 0) {
      const old = index.shift()!;
      s.removeItem(PERSIST_PREFIX + old.k);
      total -= old.n;
    }
    s.setItem(PERSIST_PREFIX + key, value);
    index = [...index, { k: key, at, n: value.length }];
    s.setItem(PERSIST_INDEX, JSON.stringify(index));
  } catch {
    // Quota exceeded or storage blocked — persistence is best effort.
  }
}

function unpersist(match: (path: string) => boolean): void {
  const s = session();
  if (!s) return;
  try {
    const index = readIndex(s);
    const keep: IndexEntry[] = [];
    for (const e of index) {
      if (match(pathOf(e.k))) s.removeItem(PERSIST_PREFIX + e.k);
      else keep.push(e);
    }
    s.setItem(PERSIST_INDEX, JSON.stringify(keep));
  } catch {
    // ignore
  }
}

function loadPersisted(key: string): Slot | undefined {
  if (!isAnonymous(key) || !isPersistablePath(pathOf(key))) return undefined;
  const s = session();
  if (!s) return undefined;
  try {
    const raw = s.getItem(PERSIST_PREFIX + key);
    if (!raw) return undefined;
    const { at, data } = JSON.parse(raw) as { at: number; data: unknown };
    if (typeof at !== "number" || Date.now() - at > PERSIST_MAX_AGE_MS) return undefined;
    return { data, at, dirty: false, error: null, refreshing: false };
  } catch {
    return undefined;
  }
}

// ---- Slots ----------------------------------------------------------------

/** The slot for a key, hydrating public entries from sessionStorage on first read.
 *  Returns the same object until the slot changes (a useSyncExternalStore need). */
export function peek<T>(key: string): Slot<T> | undefined {
  let slot = slots.get(key);
  if (!slot) {
    slot = loadPersisted(key);
    if (slot) slots.set(key, slot);
  }
  return slot as Slot<T> | undefined;
}

function notify(key: string): void {
  listeners.get(key)?.forEach((cb) => cb());
}

function patch(key: string, change: Partial<Slot>): void {
  const old = slots.get(key);
  slots.set(key, {
    data: undefined,
    at: 0,
    dirty: false,
    error: null,
    refreshing: false,
    ...old,
    ...change,
  });
  notify(key);
}

/** Is there cached data young enough to show at all? */
export function isUsable(slot: Slot | undefined, now = Date.now()): boolean {
  return slot?.data !== undefined && now - slot.at <= STALE_MS;
}

export function isFresh(slot: Slot | undefined, now = Date.now()): boolean {
  return slot?.data !== undefined && !slot.dirty && now - slot.at <= FRESH_MS;
}

/** Store data directly (optimistic updates, or seeding from a mutation reply). */
export function setData<T>(key: string, data: T): void {
  const at = Date.now();
  patch(key, { data, at, dirty: false, error: null });
  persist(key, data, at);
}

/**
 * Optimistic update: rewrite the cached data of every slot whose path matches,
 * right now, so every component showing it updates at once. Returns a rollback
 * that puts the previous data back (call it if the request fails). Nothing is
 * persisted — the server's answer (or the refetch a mutation triggers) replaces it.
 */
export function optimistic<T>(
  match: (path: string) => boolean,
  update: (data: T, path: string) => T
): () => void {
  const before = new Map<string, unknown>();
  for (const [key, slot] of [...slots]) {
    const path = pathOf(key);
    if (slot.data === undefined || !match(path)) continue;
    before.set(key, slot.data);
    slots.set(key, { ...slot, data: update(slot.data as T, path) });
    notify(key);
  }
  return () => {
    for (const [key, data] of before) {
      const slot = slots.get(key);
      if (!slot) continue;
      slots.set(key, { ...slot, data });
      notify(key);
    }
  };
}

/**
 * Fetch `fetcher` and store the result under `key`. Concurrent calls for one key
 * share a single request. Failures keep any data already cached and record the
 * error on the slot instead of throwing.
 */
export function revalidate<T>(key: string, fetcher: () => Promise<T>): Promise<void> {
  const running = inflight.get(key);
  if (running) return running.promise;
  patch(key, { refreshing: true });
  // Only the newest request for a key may write its slot: invalidate() starts a
  // fresh one and the older answer (pre-mutation data) must not land after it.
  const id = ++requestSeq;
  const promise = fetcher()
    .then((data) => {
      if (inflight.get(key)?.id !== id) return;
      const at = Date.now();
      patch(key, { data, at, dirty: false, error: null, refreshing: false });
      persist(key, data, at);
    })
    .catch((err: unknown) => {
      if (inflight.get(key)?.id !== id) return;
      patch(key, {
        error: err instanceof Error ? err : new Error(String(err)),
        refreshing: false,
      });
    })
    .finally(() => {
      if (inflight.get(key)?.id === id) inflight.delete(key);
    });
  inflight.set(key, { id, promise });
  return promise;
}

/** Re-fetch regardless of freshness (the hook's `reload`). */
export function reload(key: string): Promise<void> {
  const fetcher = fetchers.get(key);
  if (!fetcher) return Promise.resolve();
  bypassHttpCache();
  return revalidate(key, fetcher);
}

/**
 * Subscribe to a key. While at least one subscriber is mounted, `fetcher` is kept
 * so that `invalidate()` and the `online` event can refresh the data in place.
 */
export function watch(key: string, fetcher: Fetcher, onChange: () => void): () => void {
  let set = listeners.get(key);
  if (!set) listeners.set(key, (set = new Set()));
  set.add(onChange);
  fetchers.set(key, fetcher);
  return () => {
    set.delete(onChange);
    if (set.size === 0) {
      listeners.delete(key);
      fetchers.delete(key);
    }
  };
}

/** Kick off a (deduplicated) refresh unless the cached data is still fresh. */
export function ensureFresh(key: string, fetcher: Fetcher): void {
  if (isFresh(peek(key))) return;
  void revalidate(key, fetcher);
}

/**
 * Mark every entry whose path starts with `prefix` as stale and refresh the ones
 * somebody is currently looking at. Stale data stays visible until the new data
 * arrives, so a mutation never makes the screen flash empty.
 */
export function invalidate(prefix: string): void {
  bypassHttpCache();
  for (const [key, slot] of slots) {
    if (!key.startsWith(prefix)) continue;
    slots.set(key, { ...slot, dirty: true, refreshing: false });
    notify(key);
    inflight.delete(key); // anything already running predates this change
    const fetcher = fetchers.get(key);
    if (fetcher) void revalidate(key, fetcher);
  }
  unpersist((path) => path.startsWith(prefix));
}

/** Forget everything in memory (login / logout / session expiry). Public
 *  persisted entries are anonymous data, so they may stay. */
export function clearAll(): void {
  const keys = [...slots.keys()];
  slots.clear();
  inflight.clear();
  // Subscribers re-render, recompute their key from the (new) token and refetch.
  for (const key of keys) notify(key);
}

// Coming back online: refresh whatever failed or went stale while we were away.
if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    for (const [key, fetcher] of fetchers) {
      const slot = slots.get(key);
      if (!slot || slot.error || !isFresh(slot)) void revalidate(key, fetcher);
    }
  });
}
