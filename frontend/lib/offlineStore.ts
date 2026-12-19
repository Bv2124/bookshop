// Thin promise wrapper over IndexedDB for the offline feature. Every function is
// safe to call where IndexedDB does not exist (server render, old/private
// browsers): reads come back empty and writes are no-ops.
//
// Stores
//   manifest   one row per user: the last /library/offline-manifest/ answer
//   downloads  metadata of each stored file (the bytes live in the Cache API)
//   outbox     writes queued while offline, replayed in seq order when back online

import type { DownloadRecord, OfflineManifest, OutboxItem } from "./offlineLogic";
import { downloadKey } from "./offlineLogic";

const DB_NAME = "vaasi-offline";
const DB_VERSION = 1;

interface ManifestRow {
  userId: number;
  manifest: OfflineManifest;
  fetchedAt: number;
}
type DownloadRow = DownloadRecord & { key: string };

let dbPromise: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          db.createObjectStore("manifest", { keyPath: "userId" });
          db.createObjectStore("downloads", { keyPath: "key" }).createIndex("byUser", "userId");
          db.createObjectStore("outbox", { keyPath: "seq", autoIncrement: true }).createIndex(
            "byUser",
            "userId"
          );
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function run<T>(
  stores: string | string[],
  mode: IDBTransactionMode,
  fallback: T,
  fn: (tx: IDBTransaction) => Promise<T> | T
): Promise<T> {
  const db = await open();
  if (!db) return fallback;
  try {
    const tx = db.transaction(stores, mode);
    const result = fn(tx);
    const value = await result;
    if (mode === "readwrite") await done(tx);
    return value;
  } catch {
    return fallback;
  }
}

// ---- manifest ---------------------------------------------------------------

export function getManifest(userId: number): Promise<{ manifest: OfflineManifest; fetchedAt: number } | null> {
  return run("manifest", "readonly", null, async (tx) => {
    const row = (await wrap(tx.objectStore("manifest").get(userId))) as ManifestRow | undefined;
    return row ? { manifest: row.manifest, fetchedAt: row.fetchedAt } : null;
  });
}

export function putManifest(userId: number, manifest: OfflineManifest): Promise<void> {
  return run("manifest", "readwrite", undefined, (tx) => {
    tx.objectStore("manifest").put({ userId, manifest, fetchedAt: Date.now() } satisfies ManifestRow);
  });
}

// ---- downloads --------------------------------------------------------------

export function putDownload(record: DownloadRecord): Promise<void> {
  return run("downloads", "readwrite", undefined, (tx) => {
    const row: DownloadRow = { ...record, key: downloadKey(record.userId, record.bookId, record.kind) };
    tx.objectStore("downloads").put(row);
  });
}

export function listDownloadRecords(userId?: number): Promise<DownloadRecord[]> {
  return run("downloads", "readonly", [] as DownloadRecord[], async (tx) => {
    const store = tx.objectStore("downloads");
    const rows = (await wrap(
      userId === undefined ? store.getAll() : store.index("byUser").getAll(userId)
    )) as DownloadRow[];
    return rows.map(({ key, ...record }) => {
      void key;
      return record;
    });
  });
}

export function deleteDownloadRecord(userId: number, bookId: number, kind: DownloadRecord["kind"]): Promise<void> {
  return run("downloads", "readwrite", undefined, (tx) => {
    tx.objectStore("downloads").delete(downloadKey(userId, bookId, kind));
  });
}

// ---- outbox -----------------------------------------------------------------

/** Add a write; resolves with its seq (0 when storage is unavailable). */
export async function outboxAdd(item: Omit<OutboxItem, "seq">): Promise<number> {
  return run("outbox", "readwrite", 0, async (tx) => {
    const seq = (await wrap(tx.objectStore("outbox").add(item))) as number;
    return seq;
  });
}

export function outboxList(userId: number): Promise<OutboxItem[]> {
  return run("outbox", "readonly", [] as OutboxItem[], async (tx) => {
    const rows = (await wrap(tx.objectStore("outbox").index("byUser").getAll(userId))) as OutboxItem[];
    return rows.sort((a, b) => a.seq - b.seq);
  });
}

export function outboxDelete(seqs: number[]): Promise<void> {
  if (seqs.length === 0) return Promise.resolve();
  return run("outbox", "readwrite", undefined, (tx) => {
    const store = tx.objectStore("outbox");
    for (const s of seqs) store.delete(s);
  });
}

// ---- wipe -------------------------------------------------------------------

/** Remove everything stored for one user (all three stores). */
export function clearUser(userId: number): Promise<void> {
  return run(["manifest", "downloads", "outbox"], "readwrite", undefined, async (tx) => {
    tx.objectStore("manifest").delete(userId);
    for (const name of ["downloads", "outbox"]) {
      const store = tx.objectStore(name);
      const keys = (await wrap(store.index("byUser").getAllKeys(userId))) as IDBValidKey[];
      for (const k of keys) store.delete(k);
    }
  });
}

/** Remove everything, whoever it belongs to. */
export function clearEverything(): Promise<void> {
  return run(["manifest", "downloads", "outbox"], "readwrite", undefined, (tx) => {
    for (const name of ["manifest", "downloads", "outbox"]) tx.objectStore(name).clear();
  });
}
