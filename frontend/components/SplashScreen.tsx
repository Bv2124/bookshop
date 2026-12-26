"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Spinner } from "@/components/ui";
import { useConstrainedNetwork } from "@/lib/network";
import { safeStorage } from "@/lib/storage";

/**
 * Intro splash: plays public/vaasi-initial-load.webp (a ~3s logo draw-on) ONCE per
 * device — the first ever visit. Every later visit skips it entirely, so public
 * pages are never held back by branding.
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
 * On data-saver or a 2G-class connection the animation (150 KB) would compete with the
 * app's own data: the intro is skipped, a still logo + spinner show for a moment,
 * and the device is NOT marked as having seen the intro, so it plays later on a
 * good connection.
 */

export const INTRO_SEEN_KEY = "vaasi_intro_seen_v1";
// The intro animation is 3.04s long; hold until it has finished drawing.
export const INTRO_MS = 3100;
const FADE_MS = 350;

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
    const t = setTimeout(() => setPhase("fade"), constrained ? 0 : INTRO_MS);
    return () => clearTimeout(t);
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
      {mounted && constrained && (
        <div className="flex flex-col items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icon_transparent.webp"
            alt=""
            width={96}
            height={44}
            draggable={false}
            className="h-20 w-auto select-none"
          />
          <Spinner />
        </div>
      )}
      {mounted && !constrained && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src="/vaasi-initial-load.webp"
          alt=""
          width={640}
          height={360}
          draggable={false}
          className="h-auto w-[min(92vw,34rem)] select-none mix-blend-multiply dark:mix-blend-screen dark:hue-rotate-180 dark:invert"
        />
      )}
    </div>
  );
}
