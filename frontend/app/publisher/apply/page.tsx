"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiError, applyAsPublisher, getMyPublisher } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { serverMessage } from "@/lib/errors";
import type { PublisherProfile } from "@/lib/types";
import { normaliseUrl } from "@/lib/upload";
import { PublisherStatusBadge } from "@/components/publisher/StatusBadge";
import { PageHeader } from "@/components/PageKit";
import { Alert, btnPrimary, btnSecondary, card, input, label, muted, PageLoader, Spinner } from "@/components/ui";

export default function PublisherApplyPage() {
  const { user, refreshUser } = useAuth();
  const router = useRouter();
  const status = user?.publisher_status ?? null;

  const [existing, setExisting] = useState<PublisherProfile | null>(null);
  const [loading, setLoading] = useState(Boolean(status));
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [website, setWebsite] = useState("");
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [submitted, setSubmitted] = useState(false);
  const termsRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (status === "approved") {
      router.replace("/publisher");
      return;
    }
    if (!status) return;
    let alive = true;
    getMyPublisher()
      .then((p) => {
        if (!alive) return;
        setExisting(p);
        // Re-applying after a rejection starts from what they sent before.
        setDisplayName(p.display_name);
        setBio(p.bio);
        setWebsite(p.website);
      })
      .catch(() => {})
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [status, router]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    // The button stays enabled so the reason is explained, not hidden (Feedback).
    if (!accept) {
      setFieldErrors({ accept_terms: ["Please tick the box to confirm you have the rights and accept the Publisher terms."] });
      termsRef.current?.focus();
      return;
    }
    const site = normaliseUrl(website);
    setWebsite(site);
    setBusy(true);
    try {
      // Payout details are asked for after approval, in the publisher profile
      // (Progressive disclosure): nobody shares bank details just to apply.
      // The payout fields are left out entirely, not sent as "": a rejected
      // applicant re-applying would otherwise have their saved details wiped.
      await applyAsPublisher({
        display_name: displayName.trim(),
        bio: bio.trim(),
        website: site,
        accept_terms: accept,
      });
      await refreshUser();
      setSubmitted(true);
    } catch (err) {
      setError(serverMessage(err, "Couldn't send your application. Please try again."));
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
    } finally {
      setBusy(false);
    }
  }

  const fe = (k: string) =>
    fieldErrors[k] ? <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors[k].join(" ")}</p> : null;

  if (loading || status === "approved") return <PageLoader />;

  if (submitted || status === "pending") {
    return (
      <div className={`${card} anim-fade-up space-y-3 p-6`}>
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
            {submitted ? "Application sent" : "Application under review"}
          </h1>
          <PublisherStatusBadge status="pending" />
        </div>
        <p className={`text-sm ${muted}`}>
          An admin will review your application{existing ? ` for “${existing.display_name}”` : ""}. You&apos;ll get
          an email as soon as there&apos;s a decision.
        </p>
        <div className="rounded-lg border border-zinc-200 p-4 text-sm dark:border-zinc-800">
          <p className="font-medium text-zinc-900 dark:text-zinc-100">What happens next</p>
          <ol className={`mt-1 list-decimal space-y-0.5 pl-5 ${muted}`}>
            <li>We check your details{user && !user.email_verified ? " (verify your email so the decision reaches you)" : ""}.</li>
            <li>Once approved, the publisher studio unlocks: add your payout details and your first book.</li>
            <li>Every book is reviewed before it goes live; you earn on each sale.</li>
          </ol>
        </div>
        <div className="flex flex-wrap gap-2">
          {user && !user.email_verified && !user.is_staff && (
            <Link href="/account" className={btnPrimary}>Verify my email</Link>
          )}
          <Link href="/books" className={btnSecondary}>Back to the store</Link>
        </div>
      </div>
    );
  }

  if (status === "suspended") {
    return (
      <div className={`${card} anim-fade-up space-y-3 p-6`}>
        <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">Publisher account suspended</h1>
        <Alert>
          {existing?.status_note || "Your books are hidden from the store. Please contact support to resolve this."}
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        className="!mb-2"
        title="Sell on Vaasi"
        subtitle="Apply to become a publisher. Once approved you can list your books; every book is reviewed before it goes live, and we pay out your earnings (after our commission) manually."
      />

      {status === "rejected" && (
        <Alert>
          Your previous application wasn&apos;t approved
          {existing?.status_note ? `: ${existing.status_note}` : "."} You can update your details and apply again.
        </Alert>
      )}
      {user && !user.email_verified && !user.is_staff && (
        <Alert kind="info">
          Verify your email first — we send approval decisions there.{" "}
          <Link href="/account" className="font-medium underline">Go to account</Link>
        </Alert>
      )}
      {error && <Alert>{error}</Alert>}

      <form
        onSubmit={onSubmit}
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up space-y-4 p-6`}
      >
        <div>
          <label className={label} htmlFor="pub-name">Publisher / imprint name *</label>
          <input id="pub-name" className={input} value={displayName} required maxLength={120}
            onChange={(e) => setDisplayName(e.target.value)} />
          {fe("display_name")}
        </div>
        <div>
          <label className={label} htmlFor="pub-bio">About you</label>
          <textarea id="pub-bio" className={`${input} min-h-28`} value={bio} maxLength={2000}
            placeholder="What do you publish? Readers see this on your public page."
            onChange={(e) => setBio(e.target.value)} />
          {fe("bio")}
        </div>
        <div>
          <label className={label} htmlFor="pub-web">Website</label>
          <input id="pub-web" type="text" inputMode="url" autoCapitalize="none" className={input} value={website}
            placeholder="example.com" onChange={(e) => setWebsite(e.target.value)}
            onBlur={() => setWebsite(normaliseUrl(website))} />
          {fe("website")}
        </div>
        <p className={`text-xs ${muted}`}>
          No bank details needed to apply: you add how we should pay you after you&apos;re approved.
        </p>
        <label className="flex items-start gap-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input ref={termsRef} type="checkbox" className="mt-1 h-4 w-4" checked={accept}
            aria-invalid={fieldErrors.accept_terms ? true : undefined}
            aria-describedby={fieldErrors.accept_terms ? "pub-terms-error" : undefined}
            onChange={(e) => {
              setAccept(e.target.checked);
              if (e.target.checked) setFieldErrors(({ accept_terms: _drop, ...rest }) => rest);
            }} />
          <span>
            I have the rights to sell the books I upload, and I accept the{" "}
            <Link href="/terms#publisher-terms" className="font-medium underline" target="_blank">Publisher terms</Link>.
          </span>
        </label>
        {fieldErrors.accept_terms && (
          <p id="pub-terms-error" className="-mt-2 text-xs font-medium text-red-600 dark:text-red-400">
            {fieldErrors.accept_terms.join(" ")}
          </p>
        )}
        <button type="submit" className={btnPrimary} disabled={busy}>
          {busy ? <Spinner /> : status === "rejected" ? "Re-apply" : "Submit application"}
        </button>
      </form>
    </div>
  );
}
