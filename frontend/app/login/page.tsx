"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import { safeNext } from "@/lib/navigation";
import Container from "@/components/Container";
import GoogleSignIn from "@/components/GoogleSignIn";
import { Alert, btnPrimary, card, input, label, muted, Spinner } from "@/components/ui";
import PasswordInput from "@/components/PasswordInput";

type Field = "username" | "password";
const FIELDS: Field[] = ["username", "password"];

/** Split a DRF error into per-field messages and one form-level message, so a
 *  400 never surfaces as the generic "Request failed (400)". */
function splitErrors(err: unknown): {
  fields: Partial<Record<Field, string>>;
  form: string | null;
} {
  if (!(err instanceof ApiError)) return { fields: {}, form: "Something went wrong." };
  const fe = err.fieldErrors;
  const fields: Partial<Record<Field, string>> = {};
  for (const f of FIELDS) if (fe[f]?.[0]) fields[f] = fe[f][0];
  const form =
    fe.non_field_errors?.[0] ??
    fe.detail?.[0] ??
    (Object.keys(fields).length
      ? null
      : Object.values(fe).find((m) => m?.[0])?.[0] ??
        (err.status === 400 ? "Invalid username or password." : err.message));
  return { fields, form };
}

function LoginForm() {
  const { login, loginWithGoogle } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  // Only same-origin paths — /login?next=https://evil.example must not
  // bounce a freshly signed-in user off-site (FE-6).
  const next = safeNext(params.get("next"));
  const expired = params.get("reason") === "expired";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setBusy(true);
    try {
      await login(username, password);
      router.push(next);
      router.refresh();
    } catch (err) {
      // Correct password but the email was never confirmed: the server has just
      // mailed a fresh code, so hand over to the verification screen.
      if (err instanceof ApiError && err.status === 403 && err.fieldErrors.code?.[0] === "email_not_verified") {
        const qs = new URLSearchParams({
          username: err.fieldErrors.username?.[0] || username,
          next,
        });
        router.push(`/verify-email?${qs.toString()}`);
        return;
      }
      const { fields, form } = splitErrors(err);
      setFieldErrors(fields);
      setError(form);
      setBusy(false);
    }
  }

  async function onGoogle(credential: string) {
    setError(null);
    setFieldErrors({});
    await loginWithGoogle(credential);
    router.push(next);
    router.refresh();
  }

  const registerHref =
    next === "/library" ? "/register" : `/register?next=${encodeURIComponent(next)}`;

  return (
    <Container>
      <div className="mx-auto max-w-sm">
        <Link href="/" className="mb-6 flex flex-col items-center gap-3" aria-label="Vaasi home">
          <img src="/icon_transparent.webp" alt="Vaasi" width={435} height={200} className="h-12 w-auto" />
          <span className="font-serif text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            vaasi
          </span>
        </Link>
        <h1 className="mb-6 text-center text-2xl font-bold text-zinc-900 dark:text-zinc-100">Log in</h1>
      <form onSubmit={onSubmit} className={`${card} space-y-4 p-6`}>
        {expired && !error && (
          <Alert kind="info">Your session expired — please log in again.</Alert>
        )}
        {error && (
          <div role="alert">
            <Alert>{error}</Alert>
          </div>
        )}
        <GoogleSignIn onCredential={onGoogle} onError={setError} disabled={busy} />
        <div>
          <label className={label} htmlFor="username">
            Username
          </label>
          <input
            id="username"
            className={input}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            required
            aria-invalid={fieldErrors.username ? true : undefined}
            aria-describedby={fieldErrors.username ? "username-error" : undefined}
          />
          {fieldErrors.username && (
            <p id="username-error" className="mt-1 text-sm text-red-600 dark:text-red-400">
              {fieldErrors.username}
            </p>
          )}
        </div>
        <div>
          <label className={label} htmlFor="password">
            Password
          </label>
          <PasswordInput
            id="password"
            className={input}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
            aria-invalid={fieldErrors.password ? true : undefined}
            aria-describedby={fieldErrors.password ? "password-error" : undefined}
          />
          {fieldErrors.password && (
            <p id="password-error" className="mt-1 text-sm text-red-600 dark:text-red-400">
              {fieldErrors.password}
            </p>
          )}
        </div>
        <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
          {busy ? <Spinner /> : "Log in"}
        </button>
        <p className={`text-center text-xs ${muted}`}>
          <Link href="/forgot-password" className="font-medium underline">
            Forgot your password?
          </Link>
        </p>
      </form>
      <p className="mt-4 text-center text-sm text-zinc-500 dark:text-zinc-400">
        No account?{" "}
        <Link href={registerHref} className="font-medium text-zinc-900 underline dark:text-zinc-100">
          Sign up
        </Link>
        </p>
      </div>
    </Container>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
