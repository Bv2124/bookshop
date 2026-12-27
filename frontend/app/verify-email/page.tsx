"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { ApiError, resendSignupCode } from "@/lib/api";
import { serverMessage } from "@/lib/errors";
import { safeNext } from "@/lib/navigation";
import Container from "@/components/Container";
import { AuthCard, GlowPage, proseLink, surface } from "@/components/PageShell";
import { Alert, btnPrimary, btnSecondary, input, label, muted, Spinner } from "@/components/ui";

const RESEND_COOLDOWN = 60;

function VerifyForm() {
  const { confirmSignup } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const username = params.get("username") ?? "";
  const email = params.get("email") ?? "";
  const next = safeNext(params.get("next"));
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  // One ticking interval for the resend cooldown.
  useEffect(() => {
    timer.current = setInterval(() => setCooldown((c) => (c > 0 ? c - 1 : 0)), 1000);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await confirmSignup(username, code.trim());
      router.push(next);
      router.refresh();
    } catch (err) {
      setError(serverMessage(err, "Couldn't verify that code. Please try again."));
      setBusy(false);
    }
  }

  async function resend() {
    setError(null);
    setNotice(null);
    setResending(true);
    try {
      await resendSignupCode(username);
      setNotice("If that account is waiting for verification, a new code is on its way.");
      setCooldown(RESEND_COOLDOWN);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) setCooldown(RESEND_COOLDOWN);
      setError(serverMessage(err, "Couldn't send a new code. Please try again."));
    } finally {
      setResending(false);
    }
  }

  if (!username) {
    return (
      <GlowPage>
        <Container>
          <div className={`${surface} anim-fade-up mx-auto max-w-sm space-y-4 p-6`}>
            <Alert>That link is missing the account to verify. Sign up or log in to get a new code.</Alert>
            <div className="flex gap-2">
              <Link href="/register" className={btnPrimary}>
                Sign up
              </Link>
              <Link href="/login" className={btnSecondary}>
                Log in
              </Link>
            </div>
          </div>
        </Container>
      </GlowPage>
    );
  }

  return (
    <AuthCard
      title="Check your email"
      intro={
        <>
          We sent a 6-digit code to{" "}
          <span className="font-medium text-zinc-900 dark:text-zinc-100">{email || "your email address"}</span>.
          Enter it to finish creating your account.
        </>
      }
      footer={
        <>
          Wrong address?{" "}
          <Link href={`/register?next=${encodeURIComponent(next)}`} className={proseLink}>
            Sign up again
          </Link>{" "}
          with the same username. Already verified?{" "}
          <Link href="/login" className={proseLink}>
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {error && (
          <div role="alert" className="anim-fade-up">
            <Alert>{error}</Alert>
          </div>
        )}
        {notice && (
          <div role="status" className="anim-fade-up">
            <Alert kind="info">{notice}</Alert>
          </div>
        )}
        <div>
          <label className={label} htmlFor="code">
            Verification code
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
            autoFocus
            aria-invalid={error ? true : undefined}
          />
          <p className={`mt-1 text-xs ${muted}`}>The code expires after 10 minutes.</p>
        </div>
        <button type="submit" className={`${btnPrimary} w-full`} disabled={busy || code.length < 6}>
          {busy ? <Spinner /> : "Verify and continue"}
        </button>
        <button
          type="button"
          onClick={resend}
          className={`${btnSecondary} w-full`}
          disabled={resending || cooldown > 0}
        >
          {resending ? <Spinner /> : cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
        </button>
      </form>
    </AuthCard>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyForm />
    </Suspense>
  );
}
