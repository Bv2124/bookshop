import { useSyncExternalStore } from "react";

// Connection hints from the Network Information API (Chromium/Android only).
// Anywhere it is missing we assume a normal connection.

interface NetworkInformation {
  saveData?: boolean;
  effectiveType?: string;
}

/** True when the user asked for data saving, or the connection is 2G or slower. */
export function isConstrainedNetwork(): boolean {
  if (typeof navigator === "undefined") return false;
  const c = (navigator as Navigator & { connection?: NetworkInformation }).connection;
  if (!c) return false;
  return c.saveData === true || c.effectiveType === "slow-2g" || c.effectiveType === "2g";
}

function subscribe(onChange: () => void): () => void {
  if (typeof navigator === "undefined") return () => {};
  const c = (navigator as Navigator & {
    connection?: EventTarget;
  }).connection;
  c?.addEventListener("change", onChange);
  return () => c?.removeEventListener("change", onChange);
}

/** Hook form of isConstrainedNetwork(): false on the server and during hydration,
 *  so server and client markup agree, then the real answer. */
export function useConstrainedNetwork(): boolean {
  return useSyncExternalStore(subscribe, isConstrainedNetwork, () => false);
}

function subscribeOnline(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** Live `navigator.onLine`; true on the server and during hydration. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}
