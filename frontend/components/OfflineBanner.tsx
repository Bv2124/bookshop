"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** A thin, unobtrusive strip shown while the browser reports no connection.
 *  Cached pages keep working; the cache refreshes itself when `online` fires. */
export default function OfflineBanner() {
  // Server and hydration assume online, so the markup always matches.
  const offline = useSyncExternalStore(
    subscribe,
    () => !navigator.onLine,
    () => false
  );
  if (!offline) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 bottom-0 z-[90] bg-zinc-900 px-4 py-2 text-center text-xs font-medium text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900"
    >
      You&apos;re offline. Books you saved for offline still open; everything else needs internet.{" "}
      <Link href="/offline" className="underline underline-offset-2">
        Offline library
      </Link>
    </div>
  );
}
