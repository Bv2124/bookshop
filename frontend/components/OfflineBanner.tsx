"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import ServerWakeNotice, { useServerWaking } from "./ServerWakeNotice";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** True while the browser reports no connection. Server and hydration assume
 *  online, so the markup always matches. */
export function useIsOffline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => !navigator.onLine,
    () => false
  );
}

/** True while either bottom notice is on screen: other bottom-fixed UI (the
 *  home page's sticky join bar) steps aside instead of stacking on top of it. */
export function useBottomNoticeShowing(): boolean {
  const offline = useIsOffline();
  const waking = useServerWaking();
  return offline || waking;
}

/** A thin, unobtrusive strip shown while the browser reports no connection.
 *  Cached pages keep working; the cache refreshes itself when `online` fires. */
export default function OfflineBanner() {
  const offline = useIsOffline();
  if (!offline) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-auto bg-zinc-900 px-4 py-2 text-center text-xs font-medium text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900"
    >
      You&apos;re offline. Books you saved for offline still open; everything else needs internet.{" "}
      <Link href="/offline" className="inline-flex min-h-6 items-center underline underline-offset-2">
        Offline library
      </Link>
    </div>
  );
}

/**
 * ONE bottom stack for the site-wide notices (offline, server waking), so they
 * sit one above the other instead of on top of each other. Empty, it takes no
 * space and lets clicks through.
 */
export function BottomNotices() {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[90] flex flex-col pb-[env(safe-area-inset-bottom)]">
      <OfflineBanner />
      <ServerWakeNotice />
    </div>
  );
}
