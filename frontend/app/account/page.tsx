"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, changePassword, sendEmailCode, verifyEmail } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { serverMessage } from "@/lib/errors";
import ProtectedRoute from "@/components/ProtectedRoute";
import Container from "@/components/Container";
import { Alert, Badge, btnPrimary, btnSecondary, card, input, label, muted, Spinner } from "@/components/ui";

const PASSWORD_RULES =
  "At least 8 characters, not just numbers, not too similar to your username.";

function EmailSection() {
  const { user, refreshUser } = useAuth();
  const [step, setStep] = useState<"idle" | "code">("idle");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!user) return null;

  async function send() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await sendEmailCode();
      setNotice(res.detail);
      setStep("code");
    } catch (err) {
      // 429 = "a code was just sent"; the code screen is still the right place.
      if (err instanceof ApiError && err.status === 429) setStep("code");
      setError(serverMessage(err, "Couldn't send a code. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await verifyEmail(code.trim());
      await refreshUser();
      setStep("idle");
      setCode("");
    } catch (err) {
      setError(serverMessage(err, "Couldn't verify that code. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`${card} space-y-3 p-6`} aria-labelledby="email-heading">
      <h2 id="email-heading" className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
        Email
      </h2>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-zinc-900 dark:text-zinc-100">{user.email || "No email on file"}</span>
        {user.email && (
          <Badge tone={user.email_verified ? "green" : "red"}>
            {user.email_verified ? "Verified" : "Not verified"}
          </Badge>
        )}
      </div>
      {error && (
        <div role="alert">
          <Alert>{error}</Alert>
        </div>
      )}
      {notice && (
        <div role="status">
          <Alert kind="info">{notice}</Alert>
        </div>
      )}
      {user.email && !user.email_verified && step === "idle" && (
        <div>
          <p className={`mb-3 text-sm ${muted}`}>
            Verify your address so you can recover your account and get order receipts.
          </p>
          <button type="button" onClick={send} className={btnPrimary} disabled={busy}>
            {busy ? <Spinner /> : "Verify now"}
          </button>
        </div>
      )}
      {step === "code" && (
        <form onSubmit={confirm} className="space-y-3">
          <div>
            <label className={label} htmlFor="verify-code">
              6-digit code
            </label>
            <input
              id="verify-code"
              className={`${input} max-w-[12rem] text-center font-mono tracking-[0.4em]`}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" className={btnPrimary} disabled={busy || code.length < 6}>
              {busy ? <Spinner /> : "Confirm"}
            </button>
            <button type="button" onClick={send} className={btnSecondary} disabled={busy}>
              Resend code
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function PasswordSection() {
  const { logout } = useAuth();
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ current?: string; next?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setBusy(true);
    try {
      await changePassword({ current_password: current, new_password: next });
      // The server dropped our token; clear the session and sign in afresh.
      await logout();
      router.push("/login");
    } catch (err) {
      if (err instanceof ApiError && err.status === 400) {
        const fe = err.fieldErrors;
        const fields = { current: fe.current_password?.[0], next: fe.new_password?.[0] };
        setFieldErrors(fields);
        if (!fields.current && !fields.next) setError(err.message);
      } else {
        setError(serverMessage(err, "Couldn't change your password. Please try again."));
      }
      setBusy(false);
    }
  }

  return (
    <section className={`${card} p-6`} aria-labelledby="password-heading">
      <h2 id="password-heading" className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
        Change password
      </h2>
      <p className={`mt-1 text-sm ${muted}`}>You&apos;ll be signed out everywhere and asked to log in again.</p>
      <form onSubmit={onSubmit} className="mt-4 space-y-4">
        {error && (
          <div role="alert">
            <Alert>{error}</Alert>
          </div>
        )}
        <div>
          <label className={label} htmlFor="current-password">
            Current password
          </label>
          <input
            id="current-password"
            type="password"
            className={input}
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
            required
            aria-invalid={fieldErrors.current ? true : undefined}
            aria-describedby={fieldErrors.current ? "current-password-error" : undefined}
          />
          {fieldErrors.current && (
            <p id="current-password-error" className="mt-1 text-sm text-red-600 dark:text-red-400">
              {fieldErrors.current}
            </p>
          )}
        </div>
        <div>
          <label className={label} htmlFor="new-password">
            New password
          </label>
          <input
            id="new-password"
            type="password"
            className={input}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            autoComplete="new-password"
            minLength={8}
            required
            aria-invalid={fieldErrors.next ? true : undefined}
            aria-describedby={fieldErrors.next ? "new-password-error new-password-rules" : "new-password-rules"}
          />
          <p id="new-password-rules" className={`mt-1 text-xs ${muted}`}>
            {PASSWORD_RULES}
          </p>
          {fieldErrors.next && (
            <p id="new-password-error" className="mt-1 text-sm text-red-600 dark:text-red-400">
              {fieldErrors.next}
            </p>
          )}
        </div>
        <button type="submit" className={btnPrimary} disabled={busy}>
          {busy ? <Spinner /> : "Update password"}
        </button>
      </form>
    </section>
  );
}

function AccountInner() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <Container className="mx-auto max-w-xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">Account</h1>
        <p className={`mt-1 text-sm ${muted}`}>
          Signed in as <span className="font-medium text-zinc-900 dark:text-zinc-100">{user.username}</span>
        </p>
      </div>
      <EmailSection />
      <PasswordSection />
    </Container>
  );
}

export default function AccountPage() {
  return (
    <ProtectedRoute>
      <AccountInner />
    </ProtectedRoute>
  );
}
