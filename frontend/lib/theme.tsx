"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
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

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemePref>("system");
  const [resolved, setResolved] = useState<Resolved>("light");

  // Load the stored preference once on mount (the no-flash script in the
  // document head has already set the correct class before first paint).
  useEffect(() => {
    // Via safeStorage: blocked storage (Safari private mode, extensions) must
    // fall back to "system", not take down the whole tree.
    const raw = safeStorage.get(THEME_KEY);
    const stored: ThemePref = raw === "light" || raw === "dark" ? raw : "system";
    setThemeState(stored);
  }, []);

  // Resolve the preference to a concrete theme and keep it in sync with the OS
  // when the preference is "system".
  useEffect(() => {
    const r: Resolved = theme === "system" ? (systemDark() ? "dark" : "light") : theme;
    setResolved(r);
    applyClass(r);

    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      const rr: Resolved = mq.matches ? "dark" : "light";
      setResolved(rr);
      applyClass(rr);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  const setTheme = useCallback((t: ThemePref) => {
    safeStorage.set(THEME_KEY, t);
    setThemeState(t);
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
