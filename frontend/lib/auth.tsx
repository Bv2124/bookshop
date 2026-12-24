"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import * as api from "./api";
import { clearAll } from "./cache";
import { track } from "./analytics";
import { clearMediaTickets } from "./mediaTicket";
import { flushOutbox, onSessionSuspended, onSignedIn, onSignedOut, verifyEntitlements } from "./offline";
import { getSessionUserId } from "./session";
import { safeStorage } from "./storage";
import type { RegisterResult, User } from "./types";

// The last known user, kept next to the token. It lets protected pages render at
// once on a return visit (the session is re-checked in the background) and lets
// the app start offline. Removed together with the token.
const USER_KEY = "vaasi_user_v1";

function readSnapshot(): User | null {
  const raw = safeStorage.get(USER_KEY);
  if (!raw) return null;
  try {
    const u = JSON.parse(raw) as User;
    return u && typeof u.id === "number" && typeof u.username === "string" ? u : null;
  } catch {
    return null;
  }
}

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  /** Sign in (or sign up) with a Google ID token from "Continue with Google". */
  loginWithGoogle: (credential: string) => Promise<void>;
  /** Creates the account and emails a code; the user is NOT signed in yet. */
  register: (username: string, email: string, password: string) => Promise<RegisterResult>;
  /** Confirms the emailed code and signs the user in. */
  confirmSignup: (username: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Re-read /auth/me (e.g. after verifying an email) so the UI follows. */
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Take on a signed-in user: remember them, point offline storage at them (wiping
  // another account's data first), then in the background re-confirm what they may
  // read offline and replay writes queued while offline.
  const adopt = useCallback((u: User) => {
    safeStorage.set(USER_KEY, JSON.stringify(u));
    setUser(u);
    const start = getSessionUserId() === u.id ? Promise.resolve() : onSignedIn(u.id);
    void start.then(() => {
      void verifyEntitlements();
      void flushOutbox();
    });
  }, []);

  // First load. Public pages never wait for this: it runs in the background.
  // With a saved session we show the last known user straight away (and while
  // offline) and confirm it with /me; no saved user means we wait for /me.
  // Only a 401 means the token is dead; a network blip (status 0) or a 5xx
  // keeps it so the next load can sign the user straight back in.
  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      await Promise.resolve(); // state updates below happen outside the effect body
      if (cancelled) return;
      if (!api.getToken()) {
        setLoading(false);
        return;
      }
      const saved = readSnapshot();
      if (saved) {
        adopt(saved);
        setLoading(false);
      }
      try {
        const fresh = await api.getMe();
        if (!cancelled) adopt(fresh);
      } catch (err) {
        if (err instanceof api.ApiError && err.status === 401) {
          api.clearToken();
          safeStorage.remove(USER_KEY);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void boot();
    return () => {
      cancelled = true;
    };
  }, [adopt]);

  // Signing in or out in another tab: start this one afresh.
  useEffect(() => api.watchForSessionChange(() => window.location.reload()), []);

  // Any request that comes back 401 (token deleted or expired server-side)
  // already cleared the token in api.ts; drop the user so the UI follows.
  useEffect(() => {
    const onExpired = () => {
      clearAll();
      clearMediaTickets();
      safeStorage.remove(USER_KEY);
      // Saved copies stay on the device (the same person can sign back in), but
      // stop being served until then.
      onSessionSuspended();
      setUser(null);
    };
    window.addEventListener(api.AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(api.AUTH_EXPIRED_EVENT, onExpired);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const { token, user } = await api.login({ username, password });
    api.setToken(token);
    clearAll();
    adopt(user);
  }, [adopt]);

  const loginWithGoogle = useCallback(async (credential: string) => {
    const { token, user } = await api.googleLogin(credential);
    api.setToken(token);
    clearAll();
    adopt(user);
    track("login_google");
  }, [adopt]);

  const register = useCallback(
    (username: string, email: string, password: string) =>
      api.register({ username, email, password }),
    []
  );

  const confirmSignup = useCallback(async (username: string, code: string) => {
    const { token, user } = await api.confirmSignup(username, code);
    api.setToken(token);
    clearAll();
    adopt(user);
    track("signup_verify");
  }, [adopt]);

  const refreshUser = useCallback(async () => {
    try {
      const fresh = await api.getMe();
      safeStorage.set(USER_KEY, JSON.stringify(fresh));
      setUser(fresh);
    } catch {
      // Leave the current user in place; a 401 is handled in api.ts.
    }
  }, []);

  const logout = useCallback(async () => {
    // Last chance to deliver writes queued offline (needs the token); don't wait long.
    await Promise.race([flushOutbox().catch(() => 0), new Promise((r) => setTimeout(r, 3000))]);
    try {
      await api.logout();
    } catch {
      // Even if the server call fails, clear the local session.
    }
    api.clearToken();
    clearAll();
    clearMediaTickets();
    safeStorage.remove(USER_KEY);
    setUser(null);
    // Offline copies, the manifest and any unsent writes belong to the account:
    // gone from this device on logout.
    await onSignedOut();
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, loginWithGoogle, register, confirmSignup, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}
