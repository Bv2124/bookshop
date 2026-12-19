"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isOffline, mediaUrlWithTicket } from "./api";
import type { MediaKind } from "./api";
import { getTicketCached } from "./mediaTicket";
import { localMediaUrl, reportLocalFailure } from "./offline";

/**
 * Resolve a URL for a protected medium: a local offline copy when this device
 * holds a valid one (instant, works without a connection), otherwise a streaming
 * URL carrying a short-lived ticket.
 *
 * Tickets (see lib/api.ts and store/signing.py) replace the account token in the
 * URL. A ticket only has to be valid at the moment a request *starts*, but long
 * content outlives one: <audio> issues a fresh Range request every time the
 * listener seeks, and an audiobook can run for hours. So we re-issue ahead of
 * expiry and hand back a new URL. A ticket the user's hover already prefetched
 * (lib/mediaTicket.ts) is reused, so the stream starts without that round trip.
 *
 * Returned URL changes on refresh. Media elements handle that badly — resetting
 * `src` restarts playback — so callers pass it to the element ONCE (as the
 * initial src) and rely on `latest()` when they need a currently-valid URL, e.g.
 * for a manual retry. `PdfReader` is the exception: PDF.js reads the URL once at
 * load time and buffers, so it only ever needs the first value.
 *
 * `local` says the URL is an offline copy. If it fails to play, call
 * `fallbackToNetwork()` to drop the copy and fall back to streaming.
 */

interface Result {
  key: string;
  src: string | null;
  error: string | null;
  local: boolean;
}

export function useMediaSrc(bookId: number, kind: MediaKind, enabled = true) {
  const key = `${bookId}:${kind}`;
  const [result, setResult] = useState<Result | null>(null);
  // The medium whose local copy failed: stream it instead.
  const [networkOnly, setNetworkOnly] = useState<string | null>(null);
  const latestRef = useRef<string | null>(null);
  const forced = networkOnly === key;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    latestRef.current = null;

    const fail = (error: string) => setResult({ key, src: null, error, local: false });

    const issue = async () => {
      try {
        const { ticket, expires_in } = await getTicketCached(bookId, kind);
        if (cancelled) return;
        const url = mediaUrlWithTicket(bookId, kind, ticket);
        latestRef.current = url;
        // Don't yank a playing element's src: keep the first URL we handed out.
        setResult((prev) =>
          prev && prev.key === key && prev.src ? prev : { key, src: url, error: null, local: false }
        );
        // Refresh at 75% of the lifetime, with a sane floor.
        const ms = Math.max(30, Math.floor((expires_in || 300) * 0.75)) * 1000;
        timer = setTimeout(issue, ms);
      } catch (e) {
        if (cancelled) return;
        setResult((prev) =>
          prev && prev.key === key && prev.src
            ? prev // already playing: a failed refresh is not fatal yet
            : {
                key,
                src: null,
                error: e instanceof Error ? e.message : "Could not open this file.",
                local: false,
              }
        );
      }
    };

    const start = async () => {
      if (!forced) {
        const local = await localMediaUrl(bookId, kind).catch(() => ({ url: null } as const));
        if (cancelled) return;
        if (local.url) {
          latestRef.current = local.url;
          setResult({ key, src: local.url, error: null, local: true });
          return;
        }
        if ("reason" in local && local.reason === "reconnect" && isOffline()) {
          fail("Reconnect to confirm your access to this download.");
          return;
        }
      }
      if (isOffline()) {
        fail("This needs internet - it isn't saved on this device.");
        return;
      }
      void issue();
    };
    void start();

    // Connection back after "needs internet": try again once.
    const onOnline = () => {
      if (!latestRef.current && !cancelled) void start();
    };
    window.addEventListener("online", onOnline);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener("online", onOnline);
    };
  }, [bookId, kind, enabled, forced, key]);

  const current = result && result.key === key ? result : null;

  /** The local copy would not play: forget it and stream instead. */
  const fallbackToNetwork = useCallback(() => {
    void reportLocalFailure(bookId, kind);
    setNetworkOnly(key);
    setResult(null);
  }, [bookId, kind, key]);

  return {
    src: current?.src ?? null,
    error: current?.error ?? null,
    local: current?.local ?? false,
    fallbackToNetwork,
    /** The most recently issued (valid) URL — use for retries. */
    latest: () => latestRef.current,
  };
}
