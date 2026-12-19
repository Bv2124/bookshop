"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getToken } from "./api";
import { cacheKey, ensureFresh, isUsable, peek, reload as reloadKey, watch } from "./cache";
import type { Slot } from "./cache";

export interface ApiData<T> {
  /** The cached or fetched data; undefined until the first answer arrives. */
  data: T | undefined;
  /** Set only while there is no data to show (a failed background refresh is silent). */
  error: Error | null;
  /** No data yet (first load, or the server render): show a skeleton. */
  loading: boolean;
  /** A request is in flight, whether or not there is data on screen. */
  refreshing: boolean;
  /** `data` belongs to the previous key (keepPrevious): dim it until the new one lands. */
  stale: boolean;
  /** Fetch again now, ignoring freshness. Clears a shown error. */
  reload: () => void;
}

const noop = () => {};
const never = () => undefined;

/**
 * Stale-while-revalidate read of one API path (see lib/cache.ts).
 *
 * `path` is the request path, e.g. `paths.books({ page })` — also the cache key
 * (plus the token); pass `null` to stay idle. Cached data is returned at once and
 * refreshed in the background if older than a minute. With `keepPrevious`, the
 * last data shown stays visible while the next key (another page, a new search)
 * loads, flagged by `stale`.
 */
export function useApiData<T>(
  path: string | null,
  fetcher: () => Promise<T>,
  opts: { keepPrevious?: boolean } = {}
): ApiData<T> {
  const key = path === null ? null : cacheKey(path, getToken());

  // The latest fetcher, so the cache can refetch with current closure values.
  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  const slot = useSyncExternalStore(
    useCallback(
      (onChange: () => void) =>
        key === null ? noop : watch(key, () => fetcherRef.current(), onChange),
      [key]
    ),
    () => (key === null ? undefined : peek<T>(key)),
    never
  ) as Slot<T> | undefined;

  useEffect(() => {
    if (key !== null) ensureFresh(key, () => fetcherRef.current());
  }, [key]);

  const usable = isUsable(slot) ? slot : undefined;
  const data = usable?.data;

  // "Adjusting state during render": remember the last data shown for keepPrevious.
  const [previous, setPrevious] = useState<T | undefined>(undefined);
  if (opts.keepPrevious && data !== undefined && data !== previous) setPrevious(data);

  const showPrevious = Boolean(opts.keepPrevious) && data === undefined && previous !== undefined;
  const shown = data ?? (showPrevious ? previous : undefined);
  const error = shown === undefined ? (slot?.error ?? null) : null;
  const refreshing = Boolean(slot?.refreshing);

  const reload = useCallback(() => {
    if (key !== null) reloadKey(key);
  }, [key]);

  return useMemo(
    () => ({
      data: shown,
      error,
      loading: path !== null && shown === undefined && error === null,
      refreshing,
      stale: showPrevious,
      reload,
    }),
    [shown, error, path, refreshing, showPrevious, reload]
  );
}
