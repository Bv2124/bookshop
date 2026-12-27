// Razorpay Checkout loader + minimal type definitions.
//
// Razorpay Checkout is a small widget served from Razorpay's CDN. We load it
// on demand (only on the checkout screen) rather than in the global layout, so
// the rest of the app stays free of third-party scripts. The loader is
// promise-based and idempotent — calling it twice reuses the single injected
// <script>.

export interface RazorpaySuccessResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface RazorpayOptions {
  /** Public key id (rzp_test_* / rzp_live_*). */
  key: string;
  /** Amount in paise (smallest unit) — must match the server-created order. */
  amount: number;
  currency: string;
  name: string;
  description?: string;
  /** The order id created server-side (order_...). */
  order_id: string;
  /** Called by Razorpay after a successful payment. */
  handler: (response: RazorpaySuccessResponse) => void;
  prefill?: { name?: string; email?: string; contact?: string };
  notes?: Record<string, string>;
  theme?: { color?: string };
  modal?: { ondismiss?: () => void };
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, cb: (response: unknown) => void) => void;
}

type RazorpayConstructor = new (options: RazorpayOptions) => RazorpayInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

const SCRIPT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

/**
 * Ensure the Razorpay Checkout script is loaded; resolve with the constructor.
 * Rejects if the script can't be fetched (offline / blocked). Safe to call
 * early (the checkout page preloads it on mount) and again at Pay.
 */
export function loadRazorpay(): Promise<RazorpayConstructor> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") {
      reject(new Error("Razorpay can only load in the browser."));
      return;
    }
    if (window.Razorpay) {
      resolve(window.Razorpay);
      return;
    }

    const onReady = () =>
      window.Razorpay
        ? resolve(window.Razorpay)
        : reject(new Error("Razorpay failed to initialise."));
    const onError = () => {
      // Drop the failed tag so the next call (e.g. Pay after a failed preload)
      // injects a fresh one instead of waiting on a dead element forever.
      document.querySelector(`script[src="${SCRIPT_SRC}"]`)?.remove();
      reject(new Error("Couldn't load the secure payment window. Check your connection and try again."));
    };

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${SCRIPT_SRC}"]`
    );
    if (existing) {
      existing.addEventListener("load", onReady);
      existing.addEventListener("error", onError);
      return;
    }

    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = onReady;
    script.onerror = onError;
    document.body.appendChild(script);
  });
}
