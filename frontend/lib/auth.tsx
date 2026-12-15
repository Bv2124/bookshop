"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import * as api from "./api";
import type { RegisterResult, User } from "./types";

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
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

  // On first load, if we have a stored token, validate it by fetching /me.
  // Only a 401 means the token is dead; a network blip (status 0) or a 5xx
  // keeps it so the next load can sign the user straight back in.
  useEffect(() => {
    if (!api.getToken()) {
      setLoading(false);
      return;
    }
    api
      .getMe()
      .then(setUser)
      .catch((err) => {
        if (err instanceof api.ApiError && err.status === 401) api.clearToken();
      })
      .finally(() => setLoading(false));
  }, []);

  // Any request that comes back 401 (token deleted or expired server-side)
  // already cleared the token in api.ts; drop the user so the UI follows.
  useEffect(() => {
    const onExpired = () => setUser(null);
    window.addEventListener(api.AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(api.AUTH_EXPIRED_EVENT, onExpired);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const { token, user } = await api.login({ username, password });
    api.setToken(token);
    setUser(user);
  }, []);

  const register = useCallback(
    (username: string, email: string, password: string) =>
      api.register({ username, email, password }),
    []
  );

  const confirmSignup = useCallback(async (username: string, code: string) => {
    const { token, user } = await api.confirmSignup(username, code);
    api.setToken(token);
    setUser(user);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      setUser(await api.getMe());
    } catch {
      // Leave the current user in place; a 401 is handled in api.ts.
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Even if the server call fails, clear the local session.
    }
    api.clearToken();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, confirmSignup, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}
