"use client";

import { useSyncExternalStore } from "react";

// Whether the end-of-chapter "Quick check" questions pop up while reading,
// listening or watching. On by default; the reader can switch them off from the
// card itself and back on from the chapter list. Kept per device.

const KEY = "vaasi.quickChecks.off";
const EVENT = "vaasi:quick-checks";
// Used when storage is blocked, so the choice still holds for this page.
let memoryOff = false;

/** True unless the reader has switched quick checks off on this device. */
export function quickChecksEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(KEY) !== "1" && !memoryOff;
  } catch {
    return !memoryOff;
  }
}

export function setQuickChecksEnabled(on: boolean): void {
  memoryOff = !on;
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "1");
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    memoryOff = e.newValue === "1"; // another tab changed it
    onChange();
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** Live value of the setting; updates in every open player when it changes. */
export function useQuickChecksEnabled(): boolean {
  return useSyncExternalStore(subscribe, quickChecksEnabled, () => true);
}
