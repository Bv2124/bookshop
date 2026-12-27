"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { confirmPasswordReset } from "@/lib/api";
import { serverMessage } from "@/lib/errors";
import Container from "@/components/Container";
import { AuthCard, GlowPage, proseLink, surface } from "@/components/PageShell";
import { Alert, btnPrimary, input, label, muted, Spinner } from "@/components/ui";
import PasswordInput from "@/components/PasswordInput";

// Mirrors Django's AUTH_PASSWORD_VALIDATORS so users see the rules up front.
const PASSWORD_RULES =
  "At least 8 characters, not just numbers, not too similar to your username or email.";

function ResetForm() {
  const params = useSearchParams();
  const sent = params.get("sent") === "1";

  const [email, setEmail] = useState(params.get("email") ?? "");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await confirmPasswordReset({ email: email.trim(), code: code.trim(), new_password: password });
      setDone(true);
    } catch (err) {
      setError(serverMessage(err, "Couldn't reset your password. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <GlowPage>
        <Container>
          <div className={`${surface} anim-pop mx-auto max-w-sm p-8 text-center`}>
            <div
              aria-hidden="true"
              className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-xl text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
            >
              ✓
            </div>
            <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">Password updated</h1>
            <p className={`mt-1 text-sm ${muted}`}>You can now sign in with your new password.</p>
            <Link href="/login" className={`${btnPrimary} mt-5`}>
              Log in
            </Link>
          </div>
        </Container>
      </GlowPage>
    );
  }

  return (
    <AuthCard
      title="Set a new password"
      footer={
        <>
          No code?{" "}
          <Link href="/forgot-password" className={proseLink}>
            Send a new one
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {sent && !error && (
          <div className="anim-fade-up">
            <Alert kind="info">
              If that address has an account, we&apos;ve sent a reset code. It expires in 10 minutes.
            </Alert>
          </div>
        )}
        {error && (
          <div role="alert" className="anim-fade-up">
            <Alert>{error}</Alert>
          </div>
        )}
        <div>
          <label className={label} htmlFor="email">
            Email
          </label>
          <input
            id="email"
            type="email"
            className={input}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
        </div>
        <div>
          <label className={label} htmlFor="code">
            Reset code
          </label>
          <input
            id="code"
            className={`${input} text-center font-mono text-lg tracking-[0.4em]`}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            pattern="[0-9]{6}"
            autoComplete="one-time-code"
            maxLength={6}
            required
          />
        </div>
        <div>
          <label className={label} htmlFor="password">
            New password
          </label>
          <PasswordInput
            id="password"
            className={input}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            minLength={8}
            required
            aria-describedby="password-rules"
          />
          <p id="password-rules" className={`mt-1 text-xs ${muted}`}>
            {PASSWORD_RULES}
          </p>
        </div>
        <button type="submit" className={`${btnPrimary} w-full`} disabled={busy || code.length < 6}>
          {busy ? <Spinner /> : "Update password"}
        </button>
      </form>
    </AuthCard>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetForm />
    </Suspense>
  );
}
