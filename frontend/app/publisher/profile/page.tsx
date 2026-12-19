"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ApiError, getMyPublisher, listMyPayouts, updateMyPublisher } from "@/lib/api";
import { friendlyError, serverMessage } from "@/lib/errors";
import { formatPriceExact } from "@/lib/format";
import type { Payout, PublisherProfile } from "@/lib/types";
import { PublisherStatusBadge } from "@/components/publisher/StatusBadge";
import { Alert, btnPrimary, card, input, label, muted, PageLoader, Spinner } from "@/components/ui";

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
  const [notice, setNotice] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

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
    setNotice(null);
    setFieldErrors({});
    setBusy(true);
    const form = new FormData();
    form.append("display_name", displayName.trim());
    form.append("bio", bio.trim());
    form.append("website", website.trim());
    form.append("payout_method", method);
    form.append("payout_details", details.trim());
    const logo = logoRef.current?.files?.[0];
    if (logo) form.append("logo", logo);
    try {
      fill(await updateMyPublisher(form));
      if (logoRef.current) logoRef.current.value = "";
      setNotice("Profile saved.");
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      setError(serverMessage(err, "Couldn't save your profile. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const fe = (k: string) =>
    fieldErrors[k] ? <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors[k].join(" ")}</p> : null;

  if (loadError) return <Alert>{loadError}</Alert>;
  if (!profile) return <PageLoader />;

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-zinc-900 dark:text-zinc-100">
            Publisher profile <PublisherStatusBadge status={profile.status} />
          </h1>
          <p className={`text-sm ${muted}`}>
            Commission rate: {Number(profile.commission_percent)}% ·{" "}
            <Link href={`/publishers/${profile.slug}`} className="underline">View public page</Link>
          </p>
        </div>
      </div>

      <form onSubmit={onSubmit} className={`${card} space-y-4 p-6`}>
        {error && <Alert>{error}</Alert>}
        {notice && <p role="status" className="text-sm font-medium text-green-700 dark:text-green-400">{notice}</p>}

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
          <input id="pf-web" type="url" className={input} value={website} placeholder="https://"
            onChange={(e) => setWebsite(e.target.value)} />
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
            className="block w-full text-sm text-zinc-600 file:mr-3 file:rounded-md file:border-0 file:bg-zinc-900 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-zinc-700 dark:text-zinc-400" />
          {fe("logo")}
        </div>

        <fieldset className="space-y-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
          <legend className="px-1 text-sm font-semibold text-zinc-700 dark:text-zinc-300">Payouts</legend>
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

        <button type="submit" className={btnPrimary} disabled={busy}>
          {busy ? <Spinner /> : "Save profile"}
        </button>
      </form>

      <section className={`${card} overflow-x-auto`} aria-labelledby="pf-payouts">
        <h2 id="pf-payouts" className="px-5 pt-5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">Payout history</h2>
        {payouts.length === 0 ? (
          <p className={`py-10 text-center text-sm ${muted}`}>No payouts yet.</p>
        ) : (
          <table className="mt-3 w-full text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Reference</th>
                <th className="px-4 py-3 font-medium">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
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
        )}
      </section>
    </div>
  );
}
