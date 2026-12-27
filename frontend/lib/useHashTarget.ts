"use client";

import { useEffect, type RefObject } from "react";

/**
 * Scroll `ref` into view when the URL points at it (`/#id`). Sections loaded as
 * separate chunks are not on the page yet when the browser (or the router, after
 * a link from another page) looks for the anchor, so the jump is lost: this
 * repeats it once the section has mounted.
 */
export function useHashTarget(id: string, ref: RefObject<HTMLElement | null>, onArrive?: () => void) {
  useEffect(() => {
    if (window.location.hash !== `#${id}`) return;
    const frame = requestAnimationFrame(() => {
      ref.current?.scrollIntoView({ block: "start" });
      onArrive?.();
    });
    return () => cancelAnimationFrame(frame);
    // Only on mount: later hash changes on this page are handled by the browser.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
