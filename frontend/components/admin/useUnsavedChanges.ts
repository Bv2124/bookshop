"use client";

import { useEffect, useRef } from "react";

const DEFAULT_MESSAGE = "You have unsaved changes. Leave this page and lose them?";

/**
 * Warns before unsaved form changes are lost (Feedback loops):
 *  - closing the tab, reloading or typing a new URL (beforeunload);
 *  - clicking any in-app link (Next <Link> included), checked in the capture phase
 *    so the confirm runs before the client-side navigation starts.
 *
 * Programmatic router.push() calls are the page's own decision (after a save), so
 * they are not intercepted; pass `dirty=false` once the data is saved. The browser
 * Back button is left alone: re-pushing history entries fights the Next router.
 */
export function useUnsavedChanges(dirty: boolean, message = DEFAULT_MESSAGE): void {
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      // Older browsers need returnValue set to show the prompt.
      e.returnValue = message;
    };

    const onClick = (e: MouseEvent) => {
      if (!dirtyRef.current || e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // opens a new tab
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return; // beforeunload covers it
      const same =
        url.pathname === window.location.pathname && url.search === window.location.search;
      if (same) return; // in-page anchor
      if (!window.confirm(message)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, message]);
}
