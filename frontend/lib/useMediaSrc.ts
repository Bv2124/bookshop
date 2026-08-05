"use client";

import { useEffect, useRef, useState } from "react";
import { getMediaTicket, mediaUrlWithTicket, type MediaKind } from "./api";

/**
 * Resolve a streaming URL for a protected medium, keeping its ticket fresh.
 *
 * Protected media URLs carry a short-lived signed ticket rather than the account
 * token (see lib/api.ts and store/signing.py). A ticket only has to be valid at
 * the moment a request *starts*, but long content outlives one: <audio> issues a
 * fresh Range request every time the listener seeks, and an audiobook can run for
 * hours. So we re-issue ahead of expiry and hand back a new URL.
 *
 * Returned URL changes on refresh. Media elements handle that badly — resetting
 * `src` restarts playback — so callers pass it to the element ONCE (as the
 * initial src) and rely on `latest()` when they need a currently-valid URL, e.g.
 * for a manual retry. `PdfReader` is the exception: PDF.js reads the URL once at
 * load time and buffers, so it only ever needs the first value.
 */
export function useMediaSrc(bookId: number, kind: MediaKind, enabled = true) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latestRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const issue = async () => {
      try {
        const { ticket, expires_in } = await getMediaTicket(bookId, kind);
        if (cancelled) return;
        const url = mediaUrlWithTicket(bookId, kind, ticket);
        latestRef.current = url;
        setSrc((prev) => prev ?? url); // don't yank a playing element's src
        setError(null);
        // Refresh at 75% of the lifetime, with a sane floor.
        const ms = Math.max(30, Math.floor((expires_in || 300) * 0.75)) * 1000;
        timer = setTimeout(issue, ms);
      } catch (e) {
        if (cancelled) return;
        setError(
          e instanceof Error ? e.message : "Could not open this file."
        );
      }
    };

    issue();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [bookId, kind, enabled]);

  return {
    src,
    error,
    /** The most recently issued (valid) URL — use for retries. */
    latest: () => latestRef.current,
  };
}
