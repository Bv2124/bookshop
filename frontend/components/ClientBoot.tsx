"use client";

import { useEffect } from "react";
import { installMonitor } from "@/lib/monitor";
import { flushOutbox, verifyEntitlements } from "@/lib/offline";

/**
 * Invisible startup work that must run once in the browser: the error monitor,
 * the service worker (offline copies, see public/sw.js) and the reconnect hooks
 * (replay queued writes, re-check entitlements). Never blocks rendering.
 */
export default function ClientBoot() {
  useEffect(() => {
    installMonitor();

    if ("serviceWorker" in navigator) {
      const register = () => {
        // ?dev=1 tells the worker not to keep build assets, whose URLs aren't hashed in dev.
        const dev = process.env.NODE_ENV !== "production";
        navigator.serviceWorker
          .register(`/sw.js${dev ? "?dev=1" : ""}`, { scope: "/" })
          .catch(() => {
            // No service worker (private mode, blocked): the app works online as usual.
          });
      };
      if (document.readyState === "complete") register();
      else window.addEventListener("load", register, { once: true });
    }

    const onOnline = () => {
      void flushOutbox();
      void verifyEntitlements();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);
  return null;
}
