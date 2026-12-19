// Google Identity Services ("Continue with Google"), loaded lazily and only when the
// backend reports a client id (GET /auth/config/). Any failure — blocked script,
// offline, an ad blocker — resolves null so the caller simply hides the button.

export const GSI_SRC = "https://accounts.google.com/gsi/client";

export interface GoogleIdApi {
  initialize(config: {
    client_id: string;
    callback: (resp: { credential?: string }) => void;
    ux_mode?: "popup";
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
  }): void;
  renderButton(
    parent: HTMLElement,
    options: {
      type?: "standard";
      theme?: "outline" | "filled_blue" | "filled_black";
      size?: "large" | "medium" | "small";
      text?: "signin_with" | "signup_with" | "continue_with" | "signin";
      shape?: "rectangular" | "pill";
      width?: number;
      logo_alignment?: "left" | "center";
    }
  ): void;
}

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleIdApi } };
  }
}

let loading: Promise<GoogleIdApi | null> | null = null;

/** Add the GIS script once and resolve its `google.accounts.id` API (null on failure). */
export function loadGoogleIdentity(timeoutMs = 8000): Promise<GoogleIdApi | null> {
  if (typeof window === "undefined" || navigator.onLine === false) return Promise.resolve(null);
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  if (loading) return loading;
  loading = new Promise<GoogleIdApi | null>((resolve) => {
    const done = (api: GoogleIdApi | null) => {
      if (!api) loading = null; // allow a later retry (e.g. after reconnecting)
      resolve(api);
    };
    const script = document.createElement("script");
    script.src = GSI_SRC;
    script.async = true;
    script.defer = true;
    const timer = setTimeout(() => done(null), timeoutMs);
    script.onload = () => {
      clearTimeout(timer);
      done(window.google?.accounts?.id ?? null);
    };
    script.onerror = () => {
      clearTimeout(timer);
      script.remove();
      done(null);
    };
    document.head.appendChild(script);
  });
  return loading;
}
