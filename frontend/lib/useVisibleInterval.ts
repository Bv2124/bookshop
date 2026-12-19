"use client";

import { useEffect, useRef } from "react";
import type { RefObject } from "react";

/**
 * setInterval for decorative animation that only runs while it can be seen:
 * paused when the tab is hidden, when `ref`'s element is scrolled off-screen, and
 * (unless `ignoreReducedMotion`) when the visitor prefers reduced motion. Resumes
 * on its own. `enabled` switches it off entirely (e.g. the visitor took control).
 */
export function useVisibleInterval(
  tick: () => void,
  ms: number,
  ref: RefObject<Element | null>,
  { enabled = true, ignoreReducedMotion = false }: { enabled?: boolean; ignoreReducedMotion?: boolean } = {}
): void {
  const tickRef = useRef(tick);
  useEffect(() => {
    tickRef.current = tick;
  });

  useEffect(() => {
    if (!enabled) return;
    if (!ignoreReducedMotion && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const el = ref.current;
    const canObserve = el !== null && typeof IntersectionObserver !== "undefined";
    let onScreen = !canObserve; // until the observer reports, assume off-screen
    let tabShown = !document.hidden;
    let id: ReturnType<typeof setInterval> | undefined;

    const sync = () => {
      const run = onScreen && tabShown;
      if (run && id === undefined) id = setInterval(() => tickRef.current(), ms);
      else if (!run && id !== undefined) {
        clearInterval(id);
        id = undefined;
      }
    };
    const onVisibility = () => {
      tabShown = !document.hidden;
      sync();
    };
    const io = canObserve
      ? new IntersectionObserver(([entry]) => {
          onScreen = entry.isIntersecting;
          sync();
        })
      : null;
    if (io && el) io.observe(el);
    document.addEventListener("visibilitychange", onVisibility);
    sync();
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      io?.disconnect();
      if (id !== undefined) clearInterval(id);
    };
  }, [enabled, ignoreReducedMotion, ms, ref]);
}
