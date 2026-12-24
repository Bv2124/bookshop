// Fire-and-forget product analytics. track() never throws, does nothing on the
// server, drops silently while offline and sends no personal data: only the event
// name, a few scalar props, the page path (no query string) and a random visitor id
// kept in local storage, without which signed-out visitors can't be counted.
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

const SESSION_KEY = "vaasi_sid";
let memorySession: string | undefined;

/** A random id for this browser, so the funnel can follow one visitor from the
 *  first view to the purchase. Not derived from anything about the person. */
function sessionId(): string | undefined {
  const fresh = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  try {
    const store = window.localStorage;
    if (!store) return undefined;
    let id = store.getItem(SESSION_KEY);
    if (!id) {
      id = fresh();
      store.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    // Storage blocked: the id lasts as long as this tab.
    return (memorySession ??= fresh());
  }
}

export interface AnalyticsEvent {
  name: string;
  session?: string;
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
    const event = buildEvent(name, props, window.location.pathname);
    event.session = sessionId();
    const body = JSON.stringify(event);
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
