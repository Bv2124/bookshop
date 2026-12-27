"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiError, changePassword, sendEmailCode, updateMe, verifyEmail } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { serverMessage } from "@/lib/errors";
import ProtectedRoute from "@/components/ProtectedRoute";
import Container from "@/components/Container";
import { PageHeader } from "@/components/PageKit";
import { PublisherStatusBadge } from "@/components/publisher/StatusBadge";
import { Alert, Badge, btnPrimary, btnSecondary, card, input, label, muted, Spinner } from "@/components/ui";
import PasswordInput from "@/components/PasswordInput";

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
    <section
      className={`${card} anim-fade-up space-y-3 p-6 transition-shadow duration-300 hover:shadow-md`}
      style={{ animationDelay: "60ms" }}
      aria-labelledby="email-heading"
    >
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

/** Product-update emails on/off. Flips at once; a failed save flips it back. */
function EmailPrefsSection() {
  const { user, refreshUser } = useAuth();
  const [override, setOverride] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  const saved = Boolean(user.marketing_opt_in);
  // The local value wins until the refreshed user catches up with it.
  if (override !== null && override === saved) setOverride(null);
  const on = override ?? saved;

  async function toggle() {
    if (busy) return;
    const next = !on;
    setBusy(true);
    setError(null);
    setOverride(next);
    try {
      await updateMe({ marketing_opt_in: next });
      await refreshUser();
    } catch (err) {
      setOverride(null);
      setError(serverMessage(err, "Couldn't save that preference. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className={`${card} anim-fade-up space-y-3 p-6 transition-shadow duration-300 hover:shadow-md`}
      style={{ animationDelay: "120ms" }}
      aria-labelledby="prefs-heading"
    >
      <h2 id="prefs-heading" className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
        Email updates
      </h2>
      {error && (
        <div role="alert">
          <Alert>{error}</Alert>
        </div>
      )}
      <label className="flex cursor-pointer items-start gap-3 text-sm text-zinc-700 dark:text-zinc-300">
        <input
          type="checkbox"
          checked={on}
          onChange={() => void toggle()}
          className="mt-0.5 h-4 w-4 shrink-0 accent-zinc-900 dark:accent-zinc-100"
        />
        <span>
          Send me news about new books and offers.
          <span className={`mt-0.5 block text-xs ${muted}`}>
            Order receipts and account emails are always sent. Every update has an unsubscribe link.
          </span>
        </span>
      </label>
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
    <section
      className={`${card} anim-fade-up p-6 transition-shadow duration-300 hover:shadow-md`}
      style={{ animationDelay: "180ms" }}
      aria-labelledby="password-heading"
    >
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
          <PasswordInput
            id="current-password"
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
          <PasswordInput
            id="new-password"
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

const PUBLISHER_COPY = {
  none: {
    text: "Publish your own books on Vaasi. Apply, get approved, and earn on every sale.",
    cta: "Apply to sell",
    href: "/publisher/apply",
  },
  pending: {
    text: "Your application is waiting for an admin to review it. We'll email you with the decision.",
    cta: "View application",
    href: "/publisher/apply",
  },
  approved: {
    text: "You're an approved publisher. Manage your books, earnings and payouts in the studio.",
    cta: "Open publisher dashboard",
    href: "/publisher",
  },
  rejected: {
    text: "Your application wasn't approved. You can update your details and apply again.",
    cta: "Update and re-apply",
    href: "/publisher/apply",
  },
  suspended: {
    text: "Your publisher account is suspended and your books are hidden from the store.",
    cta: "View details",
    href: "/publisher/apply",
  },
} as const;

function PublisherSection() {
  const { user } = useAuth();
  if (!user) return null;
  const status = user.publisher_status ?? null;
  const copy = PUBLISHER_COPY[status ?? "none"];
  return (
    <section
      className={`${card} anim-fade-up space-y-3 p-6 transition-shadow duration-300 hover:shadow-md`}
      style={{ animationDelay: "240ms" }}
      aria-labelledby="publisher-heading"
    >
      <div className="flex items-center gap-2">
        <h2 id="publisher-heading" className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Sell on Vaasi</h2>
        {status && <PublisherStatusBadge status={status} />}
      </div>
      <p className={`text-sm ${muted}`}>{copy.text}</p>
      <Link href={copy.href} className={status === "approved" || !status ? btnPrimary : btnSecondary}>
        {copy.cta}
      </Link>
    </section>
  );
}

function AccountInner() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <Container className="mx-auto max-w-xl space-y-5">
      <PageHeader
        title="Account"
        subtitle={
          <>
            Signed in as <span className="font-medium text-zinc-900 dark:text-zinc-100">{user.username}</span>
          </>
        }
      />
      <EmailSection />
      <EmailPrefsSection />
      <PasswordSection />
      <PublisherSection />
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
