"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
} from "react";
import { safeStorage } from "./storage";

export type ThemePref = "light" | "dark" | "system";
type Resolved = "light" | "dark";

interface ThemeState {
  /** The user's stored preference. */
  theme: ThemePref;
  /** The theme actually applied right now (system resolved to light/dark). */
  resolved: Resolved;
  setTheme: (t: ThemePref) => void;
  /** Flip between light and dark (from whatever is currently resolved). */
  toggle: () => void;
}

const ThemeContext = createContext<ThemeState | null>(null);
export const THEME_KEY = "vaasi_theme";

function systemDark(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}

function applyClass(resolved: Resolved) {
  document.documentElement.classList.toggle("dark", resolved === "dark");
}

// The stored preference and the OS colour scheme are both external state, read
// with useSyncExternalStore (no setState-in-effect, no hydration mismatch: the
// server snapshot is "system"/light, and the no-flash script in the document head
// has already set the right class before first paint).
const THEME_EVENT = "vaasi:theme";
// In-memory copy so a choice still sticks for this visit when storage is blocked.
let memoryPref: ThemePref | null = null;

function readPref(): ThemePref {
  // Via safeStorage: blocked storage (Safari private mode, extensions) must fall
  // back gracefully, not take down the whole tree.
  const raw = safeStorage.get(THEME_KEY);
  if (raw === "light" || raw === "dark" || raw === "system") return raw;
  return memoryPref ?? "system";
}

function subscribePref(onChange: () => void) {
  // Same-tab changes come from setTheme's event; other tabs via "storage".
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === THEME_KEY) onChange();
  };
  window.addEventListener(THEME_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function subscribeSystem(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useSyncExternalStore<ThemePref>(subscribePref, readPref, () => "system");
  const osDark = useSyncExternalStore(subscribeSystem, systemDark, () => false);
  const resolved: Resolved = theme === "system" ? (osDark ? "dark" : "light") : theme;

  // Syncing React state OUT to the DOM is exactly what effects are for.
  useEffect(() => {
    applyClass(resolved);
  }, [resolved]);

  const setTheme = useCallback((t: ThemePref) => {
    memoryPref = t;
    safeStorage.set(THEME_KEY, t);
    window.dispatchEvent(new Event(THEME_EVENT));
  }, []);

  const toggle = useCallback(() => {
    setTheme(resolved === "dark" ? "light" : "dark");
  }, [resolved, setTheme]);

  return (
    <ThemeContext.Provider value={{ theme, resolved, setTheme, toggle }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeState {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within <ThemeProvider>");
  return ctx;
}
