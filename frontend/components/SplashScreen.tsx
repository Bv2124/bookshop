"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Spinner } from "@/components/ui";
import { useConstrainedNetwork } from "@/lib/network";
import { safeStorage } from "@/lib/storage";

/**
 * Intro splash: shows the still Vaasi logo ONCE per
 * device — the first ever visit — for at most INTRO_MS (~0.9 s), and any tap, key,
 * scroll or wheel dismisses it at once. Every later visit skips it entirely, so
 * public pages are never held back by branding (Doherty threshold, peak-end).
 *
 * "Seen" lives in localStorage under INTRO_SEEN_KEY. The inline script in
 * app/layout.tsx puts `splash-seen` on <html> before first paint and globals.css
 * hides the overlay for returning visitors, so there is no flash; on mount this
 * component also unmounts itself at once in that case.
 *
 * The splash is NEVER gated on the session check (getMe): public pages render
 * straight away, and auth resolves in the background (ProtectedRoute and the
 * navbar handle the "still checking" state themselves).
 *
 * The still logo (public/icon_transparent.webp) is the same file the navbar loads
 * with high priority, so it costs nothing extra. The ~3 s draw-on animation
 * (public/vaasi-initial-load.webp) is no longer used here: cut at 0.9 s it would
 * only ever show a half-drawn mark.
 *
 * On data-saver or a 2G-class connection the logo gets a spinner for a moment, and
 * the device is NOT marked as having seen the intro.
 */

export const INTRO_SEEN_KEY = "vaasi_intro_seen_v1";
// A first impression should not be a wait: cap the overlay just under a second
// (it fades out over FADE_MS on top of that).
export const INTRO_MS = 900;
const FADE_MS = 200;
// Any of these from the visitor means "let me in": dismiss without waiting.
const DISMISS_EVENTS = ["pointerdown", "keydown", "wheel", "scroll", "touchstart"] as const;

const subscribe = () => () => {};

export default function SplashScreen() {
  // false on the server and during hydration, true afterwards. The image only
  // mounts then, so it starts from frame 0 in step with our timer.
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const constrained = useConstrainedNetwork();
  const [phase, setPhase] = useState<"show" | "fade" | "gone">("show");

  useEffect(() => {
    if (safeStorage.get(INTRO_SEEN_KEY)) {
      // Returning visitor: no intro, no timer.
      const t = setTimeout(() => setPhase("gone"), 0);
      return () => clearTimeout(t);
    }
    // First visit: let the intro play out (or, when constrained, just a beat).
    if (!constrained) safeStorage.set(INTRO_SEEN_KEY, "1");
    const dismiss = () => setPhase((p) => (p === "show" ? "fade" : p));
    const t = setTimeout(dismiss, constrained ? 0 : INTRO_MS);
    for (const ev of DISMISS_EVENTS) window.addEventListener(ev, dismiss, { passive: true, capture: true });
    return () => {
      clearTimeout(t);
      for (const ev of DISMISS_EVENTS) window.removeEventListener(ev, dismiss, { capture: true });
    };
  }, [constrained]);

  useEffect(() => {
    if (phase !== "fade") return;
    const t = setTimeout(() => setPhase("gone"), FADE_MS);
    return () => clearTimeout(t);
  }, [phase]);

  if (phase === "gone") return null;

  return (
    <div
      id="app-splash"
      role="status"
      aria-label="Loading Vaasi"
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-background transition-opacity ease-out ${
        phase === "fade" ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
      style={{ transitionDuration: `${FADE_MS}ms` }}
    >
      {/* Before hydration (a slow first compile in dev, a slow network in prod) show
          a CSS-only spinner so the overlay is never a blank page. */}
      {!mounted && <Spinner />}
      {mounted && (
        <div className="flex flex-col items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icon_transparent.webp"
            alt=""
            width={435}
            height={200}
            draggable={false}
            className="anim-fade-up h-20 w-auto select-none"
          />
          {constrained && <Spinner />}
        </div>
      )}
    </div>
  );
}
