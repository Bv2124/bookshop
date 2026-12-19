// Fire-and-forget product analytics. track() never throws, does nothing on the
// server, drops silently while offline and sends no personal data: only the event
// name, a few scalar props and the page path (no query string).
//
// Delivery: navigator.sendBeacon (survives page unloads), falling back to a
// keepalive fetch. The backend endpoint is POST /api/events/ (204, anonymous OK,
// throttled); if it isn't there yet the failure is simply ignored.

const ENDPOINT = "/api/events/";
const MAX_NAME = 64;
const MAX_STRING = 200;
const MAX_PROPS = 12;
// Props whose NAME suggests personal data are dropped, whatever their value.
const PII_KEY = /mail|pass(word)?|token|ticket|secret|phone|address|user(name)?|^name$|signature/i;

export interface AnalyticsEvent {
  name: string;
  props?: Record<string, string | number | boolean>;
  path?: string;
}

/** Build the request body: scalars only, bounded, PII-looking keys removed. */
export function buildEvent(
  name: string,
  props?: Record<string, unknown>,
  path?: string
): AnalyticsEvent {
  const clean: Record<string, string | number | boolean> = {};
  let count = 0;
  for (const [key, value] of Object.entries(props ?? {})) {
    if (count >= MAX_PROPS) break;
    if (PII_KEY.test(key)) continue;
    if (typeof value === "string") clean[key] = value.slice(0, MAX_STRING);
    else if (typeof value === "number" && Number.isFinite(value)) clean[key] = value;
    else if (typeof value === "boolean") clean[key] = value;
    else continue;
    count += 1;
  }
  const event: AnalyticsEvent = { name: String(name).slice(0, MAX_NAME) };
  if (count > 0) event.props = clean;
  if (path) event.path = path.slice(0, 200);
  return event;
}

export function track(name: string, props?: Record<string, unknown>): void {
  try {
    if (typeof window === "undefined" || typeof navigator === "undefined") return;
    if (navigator.onLine === false) return;
    const body = JSON.stringify(buildEvent(name, props, window.location.pathname));
    if (typeof navigator.sendBeacon === "function") {
      const queued = navigator.sendBeacon(ENDPOINT, new Blob([body], { type: "application/json" }));
      if (queued) return;
    }
    if (typeof fetch === "function") {
      fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // Analytics must never break the app.
  }
}
