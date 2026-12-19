"use client";

import { useMemo, useSyncExternalStore } from "react";
import { getOfflineState, getServerOfflineState, subscribeOffline } from "./offline";
import type { DownloadProgress, OfflineState } from "./offline";
import type { DownloadRecord, OfflineKind } from "./offlineLogic";

/** The live offline state (records of this user's downloads, running downloads). */
export function useOfflineState(): OfflineState {
  return useSyncExternalStore(subscribeOffline, getOfflineState, getServerOfflineState);
}

/** Downloads of one book, by medium. */
export function useBookOffline(bookId: number): {
  supported: boolean;
  available: boolean | null;
  records: Partial<Record<OfflineKind, DownloadRecord>>;
  active: Partial<Record<OfflineKind, DownloadProgress>>;
} {
  const s = useOfflineState();
  return useMemo(() => {
    const records: Partial<Record<OfflineKind, DownloadRecord>> = {};
    for (const r of s.records) if (r.bookId === bookId) records[r.kind] = r;
    const active: Partial<Record<OfflineKind, DownloadProgress>> = {};
    for (const p of Object.values(s.active)) if (p.bookId === bookId) active[p.kind] = p;
    return { supported: s.supported, available: s.available, records, active };
  }, [s, bookId]);
}
