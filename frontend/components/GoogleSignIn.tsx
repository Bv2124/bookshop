"use client";

import { useEffect, useRef, useState } from "react";
import { getAuthConfig } from "@/lib/api";
import { loadGoogleIdentity } from "@/lib/google";
import { useTheme } from "@/lib/theme";

// One config lookup per page load, shared by the login and register forms.
let configPromise: Promise<string | null> | null = null;
function googleClientId(): Promise<string | null> {
  configPromise ??= getAuthConfig().then((c) => c?.google_client_id || null);
  return configPromise;
}

/**
 * "Continue with Google". Renders nothing unless the server has Google sign-in
 * configured AND Google's script could load (offline, blocked, disabled: all silent).
 * `onCredential` receives the ID token; it should sign in and may throw — the message
 * goes to `onError`.
 */
export default function GoogleSignIn({
  onCredential,
  onError,
  disabled = false,
}: {
  onCredential: (credential: string) => Promise<void>;
  onError: (message: string) => void;
  disabled?: boolean;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const { resolved } = useTheme();
  const [ready, setReady] = useState(false);
  // The latest handlers, so Google's one-time callback never calls a stale closure.
  const handlers = useRef({ onCredential, onError });
  useEffect(() => {
    handlers.current = { onCredential, onError };
  });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const clientId = await googleClientId();
      if (!clientId || cancelled) return;
      const api = await loadGoogleIdentity();
      if (!api || cancelled || !holder.current) return;
      api.initialize({
        client_id: clientId,
        ux_mode: "popup",
        callback: ({ credential }) => {
          if (!credential) return;
          handlers.current.onCredential(credential).catch((err: unknown) => {
            handlers.current.onError(
              err instanceof Error && err.message ? err.message : "Google sign-in failed. Please try again."
            );
          });
        },
      });
      holder.current.replaceChildren();
      api.renderButton(holder.current, {
        type: "standard",
        theme: resolved === "dark" ? "filled_black" : "outline",
        size: "large",
        text: "continue_with",
        shape: "rectangular",
        width: Math.min(320, Math.max(200, holder.current.clientWidth || 320)),
      });
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [resolved]);

  return (
    <div className={ready ? "space-y-4" : "hidden"} aria-hidden={ready ? undefined : true}>
      <div
        ref={holder}
        className={`flex min-h-[44px] justify-center ${disabled ? "pointer-events-none opacity-60" : ""}`}
      />
      <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400" aria-hidden="true">
        <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
        or
        <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
      </div>
    </div>
  );
}
