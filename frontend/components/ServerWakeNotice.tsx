"use client";

import { useSyncExternalStore } from "react";
import { isServerWaking, subscribeServerWake } from "@/lib/serverWake";

/** True while the API is slow to answer (the backend waking up). */
export function useServerWaking(): boolean {
  return useSyncExternalStore(subscribeServerWake, isServerWaking, () => false);
}

/** Shown while the API is slow to answer, which on the free hosting tier means the
 *  backend is starting up after sleeping. Disappears as soon as it answers.
 *  Rendered inside the layout's bottom notice stack (BottomNotices), so it never
 *  overlaps the offline strip. */
export default function ServerWakeNotice() {
  const waking = useServerWaking();
  if (!waking) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-auto flex items-center justify-center gap-2 bg-violet-700 px-4 py-2 text-center text-xs font-medium text-white shadow-lg"
    >
      <span
        aria-hidden
        className="inline-block h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-white/40 border-t-white"
      />
      Waking up the server — this can take up to a minute after a quiet spell. Your books are on
      the way.
    </div>
  );
}
