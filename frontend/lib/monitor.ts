// Reports uncaught browser errors as `client_error` events (see lib/analytics.ts).
// Deduplicated, and capped at 5 per page load so a render loop can't flood the API.

import { track } from "./analytics";

export const MAX_REPORTS_PER_LOAD = 5;
const MAX_MESSAGE = 200;

/** Decides which errors get reported; separated from the listeners for testing. */
export function createReporter(
  send: (message: string) => void,
  max: number = MAX_REPORTS_PER_LOAD
) {
  const seen = new Set<string>();
  return (message: string): boolean => {
    const text = (message || "Unknown error").slice(0, MAX_MESSAGE);
    if (seen.size >= max || seen.has(text)) return false;
    seen.add(text);
    send(text);
    return true;
  };
}

let installed = false;

export function installMonitor(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const report = createReporter((message) => track("client_error", { message }));
  window.addEventListener("error", (e) => {
    // Resource load failures (images etc.) bubble differently and are not errors we can act on.
    if (e.message) report(e.message);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason;
    report(r instanceof Error ? r.message : typeof r === "string" ? r : "Unhandled promise rejection");
  });
}
