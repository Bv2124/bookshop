"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiError, changePassword, getMyCertificates, sendEmailCode, updateMe, verifyEmail } from "@/lib/api";
import type { MyCertificate } from "@/lib/types";
import { useAuth } from "@/lib/auth";
import { serverMessage } from "@/lib/errors";
import ProtectedRoute from "@/components/ProtectedRoute";
import Container from "@/components/Container";
import { PageHeader } from "@/components/PageKit";
import { PublisherStatusBadge } from "@/components/publisher/StatusBadge";
import { Alert, Badge, btnPrimary, btnSecondary, card, input, label, muted, Spinner } from "@/components/ui";
import PasswordInput from "@/components/PasswordInput";
import PasswordRules from "@/components/PasswordRules";

/** A brief "✓ Saved" that fades out — confirms a setting that saves itself. */
function useSavedTick(): [boolean, () => void] {
  const [shown, setShown] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [
    shown,
    () => {
      setShown(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setShown(false), 2000);
    },
  ];
}

function SavedTick({ shown }: { shown: boolean }) {
  return (
    <span
      role="status"
      className={`text-xs font-medium text-emerald-700 transition-opacity duration-300 dark:text-emerald-400 ${
        shown ? "opacity-100" : "opacity-0"
      }`}
    >
      {shown ? "✓ Saved" : ""}
    </span>
  );
}

/** "Name on certificate": first/last name, printed on every certificate
 *  (existing ones too — the name is read live). */
function NameSection() {
  const { user, refreshUser } = useAuth();
  const [first, setFirst] = useState(user?.first_name ?? "");
  const [last, setLast] = useState(user?.last_name ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, flashSaved] = useSavedTick();
  if (!user) return null;
  const dirty = first.trim() !== (user.first_name ?? "") || last.trim() !== (user.last_name ?? "");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await updateMe({ first_name: first.trim(), last_name: last.trim() });
      await refreshUser();
      setFirst(first.trim());
      setLast(last.trim());
      flashSaved();
    } catch (err) {
      setError(serverMessage(err, "Couldn't save your name. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      id="name"
      className={`${card} anim-fade-up scroll-mt-24 space-y-3 p-6`}
      aria-labelledby="name-heading"
    >
      <h2 id="name-heading" className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
        Name on certificate
      </h2>
      <p className={`text-sm ${muted}`}>
        Printed on the certificates you earn. Without it we print your username
        {user.first_name ? "" : ` (“${user.username}”)`}.
      </p>
      {error && (
        <div role="alert">
          <Alert>{error}</Alert>
        </div>
      )}
      <form onSubmit={onSubmit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="first-name">
              First name
            </label>
            <input
              id="first-name"
              className={input}
              value={first}
              onChange={(e) => setFirst(e.target.value)}
              autoComplete="given-name"
              maxLength={150}
            />
          </div>
          <div>
            <label className={label} htmlFor="last-name">
              Last name
            </label>
            <input
              id="last-name"
              className={input}
              value={last}
              onChange={(e) => setLast(e.target.value)}
              autoComplete="family-name"
              maxLength={150}
            />
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button type="submit" className={btnPrimary} disabled={busy || !dirty}>
            {busy ? <Spinner /> : "Save name"}
          </button>
          <SavedTick shown={saved} />
        </div>
      </form>
    </section>
  );
}

/** Every certificate earned, so they can be found again after the quiz. */
function CertificatesSection() {
  const [certs, setCerts] = useState<MyCertificate[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    getMyCertificates()
      .then((c) => alive && setCerts(c))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <section id="certificates" className={`${card} anim-fade-up scroll-mt-24 space-y-3 p-6`} aria-labelledby="certs-heading">
      <h2 id="certs-heading" className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
        Certificates
      </h2>
      {failed ? (
        <p className={`text-sm ${muted}`}>Couldn&apos;t load your certificates. Refresh to try again.</p>
      ) : certs === null ? (
        <Spinner />
      ) : certs.length === 0 ? (
        <p className={`text-sm ${muted}`}>
          Pass a book&apos;s quiz to earn a shareable certificate. Look for &ldquo;Take the quiz&rdquo; when you
          finish a book.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {certs.map((c) => (
            <li key={c.code} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">{c.book_title}</p>
                <p className={`text-xs ${muted}`}>
                  Score {c.score}% · {new Date(c.issued_at).toLocaleDateString()}
                </p>
              </div>
              <Link href={c.verify_url_path} className={btnSecondary}>
                View &amp; share
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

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
  const [tick, flashTick] = useSavedTick();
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
      flashTick();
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
      <div className="flex items-center justify-between gap-3">
        <h2 id="prefs-heading" className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          Email updates
        </h2>
        <SavedTick shown={tick} />
      </div>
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
  const { user, logout } = useAuth();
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
      router.push("/login?reason=password_changed");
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
          <PasswordRules id="new-password-rules" password={next} username={user?.username} email={user?.email} />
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
      {/* Secondary for everyone but approved sellers: applying to sell is not
          what most readers come to this page for (visual hierarchy). */}
      <Link href={copy.href} className={status === "approved" ? btnPrimary : btnSecondary}>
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
      <NameSection />
      <CertificatesSection />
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
