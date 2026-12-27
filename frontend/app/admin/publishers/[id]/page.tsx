"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ApiError,
  getAdminPublisher,
  isNotFound,
  listPublisherEarnings,
  listPublisherPayouts,
  publisherAction,
  recordPublisherPayout,
  updateAdminPublisher,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { friendlyError, serverMessage } from "@/lib/errors";
import { formatPriceExact } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { AdminPublisher, EarningEntry, Payout } from "@/lib/types";
import EarningsTable from "@/components/publisher/EarningsTable";
import Pagination from "@/components/Pagination";
import { DashCard, PageHeader, StatCard } from "@/components/PageKit";
import { PublisherStatusBadge } from "@/components/publisher/StatusBadge";
import {
  Alert,
  btnDanger,
  btnPrimary,
  btnSecondary,
  card,
  input,
  label,
  muted,
  PageLoader,
  Spinner,
} from "@/components/ui";

type Action = "approve" | "reinstate" | "reject" | "suspend";

function Detail({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className={`text-xs font-medium uppercase tracking-wide ${muted}`}>{term}</dt>
      <dd className="mt-0.5 whitespace-pre-line text-sm text-zinc-900 dark:text-zinc-100">{children || "—"}</dd>
    </div>
  );
}

export default function AdminPublisherDetailPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const { user } = useAuth();
  const isSuper = Boolean(user?.is_superuser);

  const [pub, setPub] = useState<AdminPublisher | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [earnings, setEarnings] = useState<EarningEntry[]>([]);
  const [earnCount, setEarnCount] = useState(0);
  const [earnPage, setEarnPage] = useState(1);
  const [payouts, setPayouts] = useState<Payout[]>([]);

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Reject / suspend need a written reason; the form appears inline.
  const [pending, setPending] = useState<Action | null>(null);
  const [reason, setReason] = useState("");

  const [adminNote, setAdminNote] = useState("");
  const [override, setOverride] = useState("");
  const [reference, setReference] = useState("");
  const [payNote, setPayNote] = useState("");

  const sync = useCallback((p: AdminPublisher) => {
    setPub(p);
    setAdminNote(p.admin_note ?? "");
    setOverride(p.commission_override ?? "");
  }, []);

  const loadMoney = useCallback(() => {
    listPublisherPayouts(id).then(setPayouts).catch(() => {});
    listPublisherEarnings(id, { page: earnPage })
      .then((res) => {
        setEarnings(res.results);
        setEarnCount(res.count);
      })
      .catch(() => {});
  }, [id, earnPage]);

  useEffect(() => {
    getAdminPublisher(id)
      .then(sync)
      .catch((err) =>
        setLoadError(isNotFound(err) ? "Publisher not found." : friendlyError(err, "Couldn't load this publisher."))
      );
  }, [id, sync]);

  useEffect(loadMoney, [loadMoney]);

  async function run(fn: () => Promise<AdminPublisher>, done: string, fallback: string) {
    setError(null);
    setBusy(true);
    try {
      sync(await fn());
      toast(done, { tone: "success" });
      return true;
    } catch (err) {
      setError(serverMessage(err, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function doAction(action: Action) {
    if (action === "reject" || action === "suspend") {
      if (!reason.trim()) {
        setError("Please write a reason — the publisher is told why.");
        return;
      }
    }
    const needsReason = action === "reject" || action === "suspend";
    if (
      (action === "approve" || action === "reinstate") &&
      !window.confirm(
        action === "approve"
          ? `Approve “${pub!.display_name}” as a publisher?\n\nThey can start listing books (each book is still reviewed) and are emailed the decision.`
          : `Reinstate “${pub!.display_name}”? Their approved books go back on sale.`
      )
    ) {
      return;
    }
    const ok = await run(
      () => publisherAction(id, action, needsReason ? reason.trim() : undefined),
      {
        approve: "Publisher approved.",
        reinstate: "Publisher reinstated.",
        reject: "Application rejected.",
        suspend: "Publisher suspended and their books hidden.",
      }[action],
      "Couldn't update this publisher."
    );
    if (ok) {
      setPending(null);
      setReason("");
    }
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    const body: { admin_note: string; commission_override?: string | null } = { admin_note: adminNote };
    // Only superusers may touch the rate; the API rejects the field from staff.
    if (isSuper) body.commission_override = override.trim() === "" ? null : override.trim();
    await run(() => updateAdminPublisher(id, body), "Saved.", "Couldn't save those settings.");
  }

  async function recordPayout(e: React.FormEvent) {
    e.preventDefault();
    if (!pub) return;
    if (!window.confirm(`Record a payout of ${formatPriceExact(pub.balance)} to ${pub.display_name}? This marks every unpaid sale as paid.`)) return;
    setError(null);
    setBusy(true);
    try {
      await recordPublisherPayout(id, { reference: reference.trim(), note: payNote.trim() });
      setReference("");
      setPayNote("");
      toast(`Payout of ${formatPriceExact(pub.balance)} recorded.`, { tone: "success" });
      sync(await getAdminPublisher(id));
      loadMoney();
    } catch (err) {
      setError(
        err instanceof ApiError && err.fieldErrors.reference
          ? err.fieldErrors.reference.join(" ")
          : serverMessage(err, "Couldn't record that payout.")
      );
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return <Alert>{loadError}</Alert>;
  if (!pub) return <PageLoader />;

  const actions: { action: Action; label: string; danger?: boolean }[] =
    pub.status === "pending"
      ? [{ action: "approve", label: "Approve" }, { action: "reject", label: "Reject", danger: true }]
      : pub.status === "approved"
        ? [{ action: "suspend", label: "Suspend", danger: true }]
        : pub.status === "rejected"
          ? [{ action: "approve", label: "Approve anyway" }]
          : [{ action: "reinstate", label: "Reinstate" }];

  return (
    <div className="max-w-5xl space-y-4">
      <Link
        href="/admin/publishers"
        className={`anim-fade-up inline-block text-sm ${muted} transition-colors hover:text-zinc-900 hover:underline dark:hover:text-zinc-100`}
      >
        ← All publishers
      </Link>

      <PageHeader
        className="!mb-0"
        title={
          <span className="flex flex-wrap items-center gap-2">
            {pub.display_name} <PublisherStatusBadge status={pub.status} />
          </span>
        }
        subtitle={
          <>
            {pub.user.username} · {pub.user.email}{" "}
            {pub.user.email_verified ? "(verified)" : "(email not verified)"}
          </>
        }
        actions={actions.map((a) => (
            <button
              key={a.action}
              className={a.danger ? btnDanger : btnPrimary}
              disabled={busy}
              onClick={() => {
                setError(null);
                if (a.action === "reject" || a.action === "suspend") setPending(pending === a.action ? null : a.action);
                else void doAction(a.action);
              }}
            >
              {a.label}
            </button>
          ))}
      />

      {error && <Alert>{error}</Alert>}

      {pending && (
        <form
          className={`${card} anim-fade-up space-y-3 p-5`}
          onSubmit={(e) => {
            e.preventDefault();
            void doAction(pending);
          }}
        >
          <label className={label} htmlFor="reason">
            Reason for {pending === "reject" ? "rejecting" : "suspending"} (sent to the publisher) *
          </label>
          <textarea id="reason" className={`${input} min-h-20`} value={reason} maxLength={300} required autoFocus
            onChange={(e) => setReason(e.target.value)} />
          <div className="flex gap-2">
            <button type="submit" className={btnDanger} disabled={busy}>
              {busy ? <Spinner /> : pending === "reject" ? "Reject application" : "Suspend publisher"}
            </button>
            <button type="button" className={btnSecondary} onClick={() => { setPending(null); setReason(""); }}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          index={0}
          label="Balance due"
          value={Number(pub.balance) || 0}
          format={formatPriceExact}
          accent="bg-teal-500"
        />
        <StatCard
          index={1}
          label="Lifetime net"
          value={Number(pub.lifetime_net) || 0}
          format={formatPriceExact}
          accent="bg-indigo-500"
        />
        <StatCard
          index={2}
          label="Paid out"
          value={Number(pub.paid_out) || 0}
          format={formatPriceExact}
          accent="bg-emerald-500"
        />
        <StatCard
          index={3}
          label="Books"
          value={pub.book_count}
          hint={pub.pending_books ? `${pub.pending_books} in review` : undefined}
          accent="bg-violet-500"
        />
      </div>

      <DashCard title="Application" id="pd-details" index={4}>
        <dl className="grid gap-4 sm:grid-cols-2">
          <Detail term="About">{pub.bio}</Detail>
          <Detail term="Website">
            {/^https?:\/\//i.test(pub.website) ? (
              <a href={pub.website} target="_blank" rel="noopener noreferrer nofollow" className="underline">{pub.website}</a>
            ) : (
              pub.website
            )}
          </Detail>
          <Detail term="Payout method">{pub.payout_method ? pub.payout_method.toUpperCase() : ""}</Detail>
          <Detail term="Payout details">{pub.payout_details}</Detail>
          <Detail term="Last decision note">{pub.status_note}</Detail>
          <Detail term="Applied">{new Date(pub.created_at).toLocaleString()}</Detail>
          {pub.approved_at && <Detail term="Approved">{new Date(pub.approved_at).toLocaleString()}</Detail>}
          {pub.status === "approved" && (
            <Detail term="Public page">
              <Link href={`/publishers/${pub.slug}`} className="underline">/publishers/{pub.slug}</Link>
            </Detail>
          )}
        </dl>
      </DashCard>

      <DashCard title="Internal settings" id="pd-settings" index={5}>
      <form onSubmit={saveSettings} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="ps-override">Commission override (%)</label>
            <input id="ps-override" className={input} inputMode="decimal" value={override}
              placeholder={`Default ${Number(pub.default_commission_percent)}%`}
              disabled={!isSuper} onChange={(e) => setOverride(e.target.value)} />
            <p className={`mt-1 text-xs ${muted}`}>
              Effective rate: {Number(pub.commission_percent)}%.{" "}
              {isSuper ? "Leave empty to use the default. Applies to future sales only." : "Only a superuser can change this."}
            </p>
          </div>
          <div>
            <label className={label} htmlFor="ps-note">Admin note (private)</label>
            <textarea id="ps-note" className={`${input} min-h-20`} value={adminNote}
              onChange={(e) => setAdminNote(e.target.value)} />
          </div>
        </div>
        <button type="submit" className={btnPrimary} disabled={busy}>{busy ? <Spinner /> : "Save settings"}</button>
      </form>
      </DashCard>

      {/* Ledger table and its pager live in the same card. */}
      <DashCard title="Earnings ledger" id="pd-earn" index={6} meta={earnCount ? `${earnCount} entries` : undefined}>
        {earnings.length === 0 ? (
          <p className={`py-6 text-center text-sm ${muted}`}>No sales yet.</p>
        ) : (
          <div className="-mx-5 overflow-x-auto border-t border-zinc-100 dark:border-zinc-800">
            <EarningsTable rows={earnings} />
          </div>
        )}
        <Pagination count={earnCount} page={earnPage} onPageChange={setEarnPage} />
      </DashCard>

      <DashCard title="Payouts" id="pd-pay" index={7}>
        <div className="space-y-4">
        {isSuper ? (
          <form onSubmit={recordPayout} className="grid gap-3 rounded-lg border border-zinc-100 bg-zinc-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-950/40 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div>
              <label className={label} htmlFor="po-ref">Transfer reference *</label>
              <input id="po-ref" className={input} value={reference} required maxLength={120}
                placeholder="UPI / bank transaction id" onChange={(e) => setReference(e.target.value)} />
            </div>
            <div>
              <label className={label} htmlFor="po-note">Note</label>
              <input id="po-note" className={input} value={payNote} maxLength={300} onChange={(e) => setPayNote(e.target.value)} />
            </div>
            <button type="submit" className={btnPrimary} disabled={busy || Number(pub.balance) <= 0}>
              Record payout of {formatPriceExact(pub.balance)}
            </button>
            <p className={`text-xs sm:col-span-3 ${muted}`}>
              Pay {pub.display_name} first ({pub.payout_method ? pub.payout_method.toUpperCase() : "no method set"}:{" "}
              {pub.payout_details || "no details"}), then record it here. This settles the whole balance.
            </p>
          </form>
        ) : (
          <p className={`text-sm ${muted}`}>Only a superuser can record payouts.</p>
        )}
        {payouts.length === 0 ? (
          <p className={`py-4 text-center text-sm ${muted}`}>No payouts recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-2 font-medium">Date</th>
                  <th className="px-4 py-2 text-right font-medium">Amount</th>
                  <th className="px-4 py-2 font-medium">Reference</th>
                  <th className="px-4 py-2 font-medium">Note</th>
                  <th className="px-4 py-2 text-right font-medium">Sales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {payouts.map((p) => (
                  <tr key={p.id} className="transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                    <td className="whitespace-nowrap px-4 py-2">{new Date(p.created_at).toLocaleDateString()}</td>
                    <td className="px-4 py-2 text-right font-medium tabular-nums">{formatPriceExact(p.amount)}</td>
                    <td className="px-4 py-2">{p.reference}</td>
                    <td className={`px-4 py-2 ${muted}`}>{p.note || "—"}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{p.entry_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        </div>
      </DashCard>
    </div>
  );
}
