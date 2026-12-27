"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ApiError, getMyPublisher, listMyPayouts, updateMyPublisher } from "@/lib/api";
import { friendlyError, serverMessage } from "@/lib/errors";
import { formatPriceExact } from "@/lib/format";
import { toast } from "@/lib/toast";
import { normaliseUrl } from "@/lib/upload";
import { FieldError, StickySaveBar } from "@/components/admin/FormKit";
import { useUnsavedChanges } from "@/components/admin/useUnsavedChanges";
import type { Payout, PublisherProfile } from "@/lib/types";
import { PublisherStatusBadge } from "@/components/publisher/StatusBadge";
import { tbodyCls, theadCls } from "@/components/publisher/ReportTable";
import { DashCard, PageHeader } from "@/components/PageKit";
import { Alert, btnPrimary, card, input, label, muted, PageLoader, Spinner } from "@/components/ui";

const fields = (p: { display_name: string; bio: string; website: string; payout_method: string; payout_details: string }) =>
  JSON.stringify([p.display_name, p.bio, p.website, p.payout_method || "upi", p.payout_details]);

export default function PublisherProfilePage() {
  const [profile, setProfile] = useState<PublisherProfile | null>(null);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [website, setWebsite] = useState("");
  const [method, setMethod] = useState<"upi" | "bank" | "">("upi");
  const [details, setDetails] = useState("");
  const logoRef = useRef<HTMLInputElement>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [logoChosen, setLogoChosen] = useState(false);

  // Unsaved-changes guard against the last saved profile.
  const current = fields({ display_name: displayName, bio, website, payout_method: method, payout_details: details });
  const dirty = profile !== null && !busy && (current !== fields(profile) || logoChosen);
  useUnsavedChanges(dirty);

  function fill(p: PublisherProfile) {
    setProfile(p);
    setDisplayName(p.display_name);
    setBio(p.bio);
    setWebsite(p.website);
    setMethod(p.payout_method || "upi");
    setDetails(p.payout_details);
  }

  useEffect(() => {
    Promise.all([getMyPublisher(), listMyPayouts()])
      .then(([p, pay]) => {
        fill(p);
        setPayouts(pay);
      })
      .catch((err) => setLoadError(friendlyError(err, "Couldn't load your profile.")));
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    const site = normaliseUrl(website);
    setWebsite(site);
    setBusy(true);
    const form = new FormData();
    form.append("display_name", displayName.trim());
    form.append("bio", bio.trim());
    form.append("website", site);
    form.append("payout_method", method);
    form.append("payout_details", details.trim());
    const logo = logoRef.current?.files?.[0];
    if (logo) form.append("logo", logo);
    try {
      fill(await updateMyPublisher(form));
      if (logoRef.current) logoRef.current.value = "";
      setLogoChosen(false);
      toast("Profile saved.", { tone: "success" });
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      setError(serverMessage(err, "Couldn't save your profile. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const fe = (k: string) => <FieldError messages={fieldErrors[k]} />;

  if (loadError) return <Alert>{loadError}</Alert>;
  if (!profile) return <PageLoader />;

  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader
        className="!mb-2"
        title={
          <span className="flex items-center gap-2">
            Publisher profile <PublisherStatusBadge status={profile.status} />
          </span>
        }
        subtitle={
          <>
            Commission rate: {Number(profile.commission_percent)}% ·{" "}
            <Link href={`/publishers/${profile.slug}`} className="underline">View public page</Link>
          </>
        }
      />

      <form
        onSubmit={onSubmit}
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up space-y-4 p-6`}
      >
        {error && <Alert>{error}</Alert>}

        <div>
          <label className={label} htmlFor="pf-name">Publisher name *</label>
          <input id="pf-name" className={input} value={displayName} required maxLength={120}
            onChange={(e) => setDisplayName(e.target.value)} />
          {fe("display_name")}
        </div>
        <div>
          <label className={label} htmlFor="pf-bio">About</label>
          <textarea id="pf-bio" className={`${input} min-h-28`} value={bio} onChange={(e) => setBio(e.target.value)} />
          {fe("bio")}
        </div>
        <div>
          <label className={label} htmlFor="pf-web">Website</label>
          <input id="pf-web" type="text" inputMode="url" autoCapitalize="none" className={input} value={website}
            placeholder="example.com" onChange={(e) => setWebsite(e.target.value)}
            onBlur={() => setWebsite(normaliseUrl(website))} />
          {fe("website")}
        </div>
        <div>
          <label className={label} htmlFor="pf-logo">
            Logo{profile.logo && <span className="font-normal text-emerald-600"> · uploaded ✓ (replace below)</span>}
          </label>
          {profile.logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.logo} alt="Current logo" width={64} height={64} decoding="async" className="mb-2 h-16 w-16 rounded-md border border-zinc-200 object-cover dark:border-zinc-700" />
          )}
          <input id="pf-logo" ref={logoRef} type="file" accept="image/*"
            onChange={(e) => setLogoChosen(Boolean(e.target.files?.[0]))}
            className="block w-full text-sm text-zinc-600 file:mr-3 file:rounded-md file:border-0 file:bg-zinc-900 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-zinc-700 dark:text-zinc-400" />
          {fe("logo")}
        </div>

        <fieldset
          id="payouts"
          className={`space-y-3 rounded-lg border p-4 ${
            profile.payout_details
              ? "border-zinc-200 dark:border-zinc-800"
              : "border-amber-300 bg-amber-50/50 dark:border-amber-800/70 dark:bg-amber-950/20"
          }`}
        >
          <legend className="px-1 text-sm font-semibold text-zinc-700 dark:text-zinc-300">How we pay you</legend>
          {!profile.payout_details && (
            <p className="text-sm text-amber-800 dark:text-amber-300">
              Add your UPI ID or bank details so we can send your earnings.
            </p>
          )}
          <div>
            <label className={label} htmlFor="pf-method">Payout method</label>
            <select id="pf-method" className={input} value={method}
              onChange={(e) => setMethod(e.target.value as "upi" | "bank")}>
              <option value="upi">UPI</option>
              <option value="bank">Bank transfer</option>
            </select>
            {fe("payout_method")}
          </div>
          <div>
            <label className={label} htmlFor="pf-details">{method === "bank" ? "Account holder, account number and IFSC" : "UPI ID"}</label>
            <textarea id="pf-details" className={`${input} min-h-20`} value={details}
              onChange={(e) => setDetails(e.target.value)} />
            <p className={`mt-1 text-xs ${muted}`}>Only the admin who records your payouts can see this.</p>
            {fe("payout_details")}
          </div>
        </fieldset>

        <StickySaveBar dirty={dirty} uploading={false}>
          <button type="submit" className={btnPrimary} disabled={busy}>
            {busy ? <Spinner /> : "Save profile"}
          </button>
        </StickySaveBar>
      </form>

      <DashCard title="Payout history" index={2} id="pf-payouts">
        {payouts.length === 0 ? (
          <p className={`py-10 text-center text-sm ${muted}`}>No payouts yet.</p>
        ) : (
          <div className="-mx-5 -mb-5 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className={theadCls}>
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 text-right font-medium">Amount</th>
                  <th className="px-4 py-3 font-medium">Reference</th>
                  <th className="px-4 py-3 font-medium">Note</th>
                </tr>
              </thead>
              <tbody className={tbodyCls}>
                {payouts.map((p) => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap px-4 py-3 text-zinc-600 dark:text-zinc-400">{new Date(p.created_at).toLocaleDateString()}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums">{formatPriceExact(p.amount)}</td>
                    <td className="px-4 py-3">{p.reference}</td>
                    <td className={`px-4 py-3 ${muted}`}>{p.note || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DashCard>
    </div>
  );
}
