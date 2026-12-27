"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiError, applyAsPublisher, getMyPublisher } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { serverMessage } from "@/lib/errors";
import type { PublisherProfile } from "@/lib/types";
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
  const [method, setMethod] = useState<"upi" | "bank" | "">("upi");
  const [details, setDetails] = useState("");
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [submitted, setSubmitted] = useState(false);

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
        setMethod(p.payout_method || "upi");
        setDetails(p.payout_details);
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
    setBusy(true);
    try {
      await applyAsPublisher({
        display_name: displayName.trim(),
        bio: bio.trim(),
        website: website.trim(),
        payout_method: method,
        payout_details: details.trim(),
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
          An admin will review your application{existing ? ` for “${existing.display_name}”` : ""}. You&apos;ll get an
          email as soon as there&apos;s a decision, and the publisher studio unlocks once you&apos;re approved.
        </p>
        <Link href="/books" className={btnSecondary}>Back to the store</Link>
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
        className={`${card} anim-fade-up space-y-4 p-6 transition-shadow duration-300 hover:shadow-md`}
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
          <input id="pub-web" type="url" className={input} value={website} placeholder="https://"
            onChange={(e) => setWebsite(e.target.value)} />
          {fe("website")}
        </div>
        <fieldset className="space-y-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
          <legend className="px-1 text-sm font-semibold text-zinc-700 dark:text-zinc-300">How should we pay you?</legend>
          <div>
            <label className={label} htmlFor="pub-method">Payout method *</label>
            <select id="pub-method" className={input} value={method}
              onChange={(e) => setMethod(e.target.value as "upi" | "bank")}>
              <option value="upi">UPI</option>
              <option value="bank">Bank transfer</option>
            </select>
            {fe("payout_method")}
          </div>
          <div>
            <label className={label} htmlFor="pub-details">
              {method === "bank" ? "Account holder, account number and IFSC *" : "UPI ID *"}
            </label>
            <textarea id="pub-details" className={`${input} min-h-20`} value={details} required
              placeholder={method === "bank" ? "Name, A/C number, IFSC" : "yourname@bank"}
              onChange={(e) => setDetails(e.target.value)} />
            <p className={`mt-1 text-xs ${muted}`}>Only the admin who records your payouts can see this.</p>
            {fe("payout_details")}
          </div>
        </fieldset>
        <label className="flex items-start gap-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input type="checkbox" className="mt-1" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
          <span>
            I have the rights to sell the books I upload, and I accept the{" "}
            <Link href="/terms#publisher-terms" className="font-medium underline" target="_blank">Publisher terms</Link>.
          </span>
        </label>
        {fe("accept_terms")}
        <button type="submit" className={btnPrimary} disabled={busy || !accept}>
          {busy ? <Spinner /> : status === "rejected" ? "Re-apply" : "Submit application"}
        </button>
      </form>
    </div>
  );
}
