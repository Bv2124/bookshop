"use client";

// Order history ("receipts"): every payment attempt for the signed-in user,
// newest first, with the gateway order id support will ask for.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { getPayments, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { friendlyError } from "@/lib/errors";
import type { Payment } from "@/lib/types";
import { formatPrice } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { SUPPORT_EMAIL } from "@/lib/site";
import ProtectedRoute from "@/components/ProtectedRoute";
import Container from "@/components/Container";
import { PageHeader } from "@/components/PageKit";
import Pagination from "@/components/Pagination";
import { RowsSkeleton } from "@/components/Skeletons";
import { Badge, btnPrimary, card, LoadError, muted } from "@/components/ui";

const STATUS: Record<Payment["status"], { label: string; tone: "green" | "red" | "zinc" }> = {
  paid: { label: "Paid", tone: "green" },
  created: { label: "Pending", tone: "zinc" },
  failed: { label: "Failed", tone: "red" },
  refunded: { label: "Refunded", tone: "zinc" },
};

// A CREATED payment younger than this may still be in progress in another tab.
const STALE_AFTER_MS = 30 * 60 * 1000;

/** Where to resume checkout for an unfinished order, if its item is known. */
function resumeHref(p: Payment): string | null {
  if (p.kind === "book" && p.book) return `/checkout?type=book&id=${p.book}`;
  if (p.kind === "collection" && p.collection_slug)
    return `/checkout?type=collection&slug=${encodeURIComponent(p.collection_slug)}`;
  return null;
}

/** Copies the order id so nobody has to retype "order_…" for support (Miller). */
function CopyId({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      window.prompt("Copy the order id:", value);
      return;
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 2000);
  }
  return (
    <button
      type="button"
      onClick={() => void copy()}
      className="inline-flex min-h-9 items-center rounded-md px-2 text-xs font-medium text-violet-700 hover:bg-violet-50 dark:text-violet-300 dark:hover:bg-violet-500/10"
      aria-label={copied ? "Order id copied" : `Copy order id ${value}`}
    >
      {copied ? "✓ Copied" : "Copy"}
    </button>
  );
}

/** A support email with the username, order id and item already filled in. */
function helpHref(p: Payment, username: string): string {
  if (!SUPPORT_EMAIL) return "/contact";
  const subject = `Help with order ${p.gateway_order_id || `#${p.id}`}`;
  const body = [
    `Username: ${username}`,
    `Order id: ${p.gateway_order_id || `#${p.id}`}`,
    `Item: ${p.description}`,
    `Amount: ${formatPrice(p.amount)}`,
    `Date: ${dateFmt.format(new Date(p.created_at))}`,
    "",
    "What happened:",
    "",
  ].join("\n");
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

const dateFmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

function OrderList() {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const { data, error, loading, stale, reload } = useApiData(
    paths.payments({ page }),
    () => getPayments({ page }),
    { keepPrevious: true }
  );
  // Sort client-side so the order never depends on the API's default.
  const payments = useMemo(
    () =>
      [...(data?.results ?? [])].sort(
        (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
      ),
    [data]
  );
  // Fixed at mount so rendering stays pure; only used to age pending orders.
  const [now] = useState(() => Date.now());

  if (loading) return <RowsSkeleton count={4} rowClassName="h-20" />;
  if (error)
    return (
      <LoadError
        message={friendlyError(error, "Couldn't load your orders. Please try again.")}
        onRetry={reload}
      />
    );
  if (payments.length === 0)
    return (
      <div className={`${card} anim-fade-up p-10 text-center`}>
        <p className={muted}>You haven&apos;t placed any orders yet.</p>
        <Link href="/books" className={`${btnPrimary} mt-4`}>
          Browse the store
        </Link>
      </div>
    );

  return (
    <>
    <ul className={`space-y-3 transition-opacity ${stale ? "opacity-60" : ""}`} aria-busy={stale}>
      {payments.map((p, i) => {
        const isTest = p.gateway === "dev";
        const stale =
          p.status === "created" && now - Date.parse(p.created_at) > STALE_AFTER_MS;
        const base = STATUS[p.status] ?? { label: p.status, tone: "zinc" as const };
        const status = isTest && p.status === "paid"
          ? { label: "Test purchase", tone: "zinc" as const }
          : stale
            ? { label: "Not completed", tone: "zinc" as const }
            : base;
        const resume = p.status === "created" || p.status === "failed" ? resumeHref(p) : null;
        return (
          <li
            key={p.id}
            className={`${card} flex flex-col gap-2 p-4 transition-shadow duration-300 hover:shadow-md sm:flex-row sm:items-center ${i < 5 ? "anim-fade-up" : ""}`}
            style={i < 5 ? { animationDelay: `${60 + i * 40}ms` } : undefined}
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium text-zinc-900 dark:text-zinc-100">{p.description}</p>
              <p className={`text-sm ${muted}`}>
                <time dateTime={p.created_at}>{dateFmt.format(new Date(p.created_at))}</time>
                {p.gateway === "free" && " · Free"}
                {isTest && " · Test — no money was charged"}
              </p>
              {p.gateway_order_id && (
                <p className={`mt-1 flex flex-wrap items-center gap-1 font-mono text-xs ${muted}`}>
                  <span className="sr-only">Order id: </span>
                  <span className="break-all">{p.gateway_order_id}</span>
                  <CopyId value={p.gateway_order_id} />
                </p>
              )}
              <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {p.status === "paid" && !isTest && p.gateway !== "free" && (
                  <Link
                    href={`/orders/${p.id}/receipt`}
                    className="font-medium text-violet-700 underline-offset-2 hover:underline dark:text-violet-300"
                  >
                    Receipt
                  </Link>
                )}
                <a
                  href={helpHref(p, user?.username ?? "")}
                  className="font-medium text-zinc-700 underline-offset-2 hover:underline dark:text-zinc-300"
                >
                  Get help with this order
                </a>
              </p>
            </div>
            <div className="flex items-center gap-3 sm:flex-col sm:items-end sm:gap-1">
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {formatPrice(p.amount)}
              </span>
              {p.promo_code && Number(p.discount_amount) > 0 && (
                <span className="text-right text-xs">
                  <span className={`line-through ${muted}`}>
                    {formatPrice(Number(p.amount) + Number(p.discount_amount))}
                  </span>{" "}
                  <span className="text-emerald-700 dark:text-emerald-400">
                    <span aria-hidden="true">🏷️</span> {p.promo_code} −{formatPrice(p.discount_amount)}
                  </span>
                </span>
              )}
              <Badge tone={status.tone}>{status.label}</Badge>
              {resume && (
                <Link href={resume} className="text-sm font-medium text-zinc-900 underline dark:text-zinc-100">
                  Complete payment
                </Link>
              )}
            </div>
          </li>
        );
      })}
    </ul>
    <div className="mt-4">
      <Pagination count={data?.count ?? 0} page={page} onPageChange={setPage} />
    </div>
    </>
  );
}

export default function OrdersPage() {
  return (
    <ProtectedRoute>
      <Container>
        <PageHeader
          title="Orders"
          subtitle={
            <>
              Your purchases and payment attempts. Need help? Use &ldquo;Get help with this order&rdquo; —
              it fills in the details for you.
            </>
          }
        />
        <OrderList />
      </Container>
    </ProtectedRoute>
  );
}
