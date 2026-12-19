"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/lib/auth";
import { Spinner } from "@/components/ui";

/**
 * First-load splash: plays public/vaasi-initial-load.gif (a ~3s logo draw-on) once
 * per browser session, then fades out once the app is ready (the session check in
 * AuthProvider has finished). If the backend is slow to answer — a cold start on
 * the free tier can take a minute — it swaps to the looping loader rather than
 * replaying the intro.
 *
 * "Seen" is tracked in sessionStorage. The inline script in app/layout.tsx puts
 * `splash-seen` on <html> before first paint, and globals.css hides the overlay
 * for repeat visits and for reduced-motion users, so there is no flash either way.
 */

const SEEN_KEY = "vaasi_splash";
// The intro GIF is 3.04s long; hold until it has finished drawing.
const INTRO_MS = 3100;
const FADE_MS = 350;

const subscribe = () => () => {};

// Reduced-motion users (an OS setting - on Windows it is "Animation effects" off,
// which also affects remote desktops and some power-saver modes) get a still logo
// and a spinner instead of the animated intro. Hiding the splash entirely would
// leave them staring at a blank page while the app starts.
const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";
function subscribeReduced(cb: () => void) {
  const mq = window.matchMedia(REDUCED_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

export default function SplashScreen() {
  const { loading } = useAuth();
  // false on the server and during hydration, true afterwards. The GIF only
  // mounts then, so it starts from frame 0 in step with our timer.
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const reduced = useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED_QUERY).matches,
    () => false,
  );
  const [introDone, setIntroDone] = useState(false);
  const [phase, setPhase] = useState<"show" | "fade" | "gone">("show");

  useEffect(() => {
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
      /* storage blocked: the splash simply plays on every full load */
    }
    // No animation to wait for when it's a still logo.
    const t = setTimeout(() => setIntroDone(true), reduced ? 0 : INTRO_MS);
    return () => clearTimeout(t);
  }, [reduced]);

  useEffect(() => {
    if (phase === "show" && introDone && !loading) {
      const t = setTimeout(() => setPhase("fade"), 0);
      return () => clearTimeout(t);
    }
    if (phase === "fade") {
      const t = setTimeout(() => setPhase("gone"), FADE_MS);
      return () => clearTimeout(t);
    }
  }, [phase, introDone, loading]);

  if (phase === "gone") return null;

  const waiting = introDone && loading;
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
      {mounted && reduced && (
        <div className="flex flex-col items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon_transparent.png" alt="" className="h-16 w-auto" />
          <Spinner />
        </div>
      )}
      {mounted && !reduced && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={waiting ? "/vaasi-loading-loop.gif" : "/vaasi-initial-load.gif"}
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
