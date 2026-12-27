"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import { safeNext } from "@/lib/navigation";
import GoogleSignIn from "@/components/GoogleSignIn";
import { AuthCard, proseLink } from "@/components/PageShell";
import { Alert, btnCta, input, label, Spinner } from "@/components/ui";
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
        (err.status === 400 ? "That email/username and password don't match." : err.message));
  return { fields, form };
}

/** One line explaining the redirect, from where ``next`` points. */
function whyLogin(next: string): string | null {
  if (next.startsWith("/checkout")) return "Log in to finish buying — you'll come straight back to checkout.";
  if (next.startsWith("/read/")) return "Log in to open the reader and pick up where you left off.";
  if (next.startsWith("/listen/")) return "Log in to listen and keep your place.";
  if (next.startsWith("/watch/")) return "Log in to watch and keep your place.";
  if (next.includes("/quiz")) return "Log in to take the quiz and earn your certificate.";
  if (next.startsWith("/wishlist")) return "Log in to see your saved books.";
  if (next.startsWith("/orders")) return "Log in to see your orders and receipts.";
  return null;
}

function LoginForm() {
  const { login, loginWithGoogle } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  // Only same-origin paths — /login?next=https://evil.example must not
  // bounce a freshly signed-in user off-site (FE-6).
  const next = safeNext(params.get("next"));
  const reason = params.get("reason");
  const expired = reason === "expired";
  const passwordChanged = reason === "password_changed";
  const passwordReset = reason === "password_reset";
  // Say why the user is here when they were sent from a purchase or a reader
  // (Tesler: the system knows, so the user shouldn't have to guess).
  const why = whyLogin(next);

  const [username, setUsername] = useState(() => params.get("username") ?? "");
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
    <AuthCard
      brand
      title="Log in"
      intro={why ?? undefined}
      footer={
        <>
          No account?{" "}
          <Link href={registerHref} className={proseLink}>
            Sign up
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {expired && !error && (
          <div className="anim-fade-up">
            <Alert kind="info">Your session expired — please log in again.</Alert>
          </div>
        )}
        {(passwordChanged || passwordReset) && !error && (
          <div className="anim-fade-up">
            <Alert kind="info">
              {passwordChanged
                ? "Password changed. You've been signed out everywhere — log in with your new password."
                : "Password updated — log in with your new password."}
            </Alert>
          </div>
        )}
        {error && (
          <div role="alert" className="anim-fade-up">
            <Alert>{error}</Alert>
          </div>
        )}
        <GoogleSignIn onCredential={onGoogle} onError={setError} disabled={busy} />
        <div>
          <label className={label} htmlFor="username">
            Email or username
          </label>
          <input
            id="username"
            className={input}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputMode="email"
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
          <div className="flex items-baseline justify-between gap-3">
            <label className={label} htmlFor="password">
              Password
            </label>
            <Link
              href="/forgot-password"
              className="-my-2 py-2 text-xs font-medium text-violet-700 underline-offset-2 hover:underline dark:text-violet-300"
            >
              Forgot password?
            </Link>
          </div>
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
        <button type="submit" className={`${btnCta} w-full`} disabled={busy}>
          {busy ? <Spinner /> : "Log in"}
        </button>
      </form>
    </AuthCard>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
