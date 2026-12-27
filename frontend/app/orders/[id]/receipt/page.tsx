"use client";

// Printable receipt for one paid order (Jakob: shops give receipts). The
// browser's print dialog doubles as "Save as PDF".

import { use } from "react";
import Link from "next/link";
import { getPayment } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { useAuth } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { formatPrice } from "@/lib/format";
import { SUPPORT_EMAIL } from "@/lib/site";
import ProtectedRoute from "@/components/ProtectedRoute";
import Container from "@/components/Container";
import PrintButton from "@/components/PrintButton";
import { btnSecondary, card, LoadError, muted, PageLoader } from "@/components/ui";

const dateFmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeStyle: "short" });

function Receipt({ id }: { id: number }) {
  const { user } = useAuth();
  const { data: p, error, loading, reload } = useApiData(`/payments/${id}/`, () => getPayment(id));

  if (loading) return <PageLoader label="Loading receipt…" />;
  if (error || !p)
    return <LoadError message={friendlyError(error, "Couldn't load this receipt.")} onRetry={reload} />;

  const discount = Number(p.discount_amount ?? 0);
  const paid = p.status === "paid" || p.status === "refunded";
  const name = [user?.first_name, user?.last_name].filter(Boolean).join(" ") || user?.username;

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Link href="/orders" className={btnSecondary}>
          ← Orders
        </Link>
        {paid && <PrintButton />}
      </div>
      <article className={`${card} p-6 sm:p-8`} aria-labelledby="receipt-heading">
        <header className="flex items-start justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-zinc-800">
          <div>
            <p className="font-serif text-xl font-bold text-zinc-900 dark:text-zinc-100">vaasi</p>
            <h1 id="receipt-heading" className={`text-sm ${muted}`}>
              {paid ? "Receipt" : "Order summary — not paid"}
            </h1>
          </div>
          <div className="text-right text-sm">
            <p className="font-medium text-zinc-900 dark:text-zinc-100">
              <time dateTime={p.created_at}>{dateFmt.format(new Date(p.created_at))}</time>
            </p>
            {p.status === "refunded" && <p className="text-amber-700 dark:text-amber-400">Refunded</p>}
          </div>
        </header>

        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className={muted}>Billed to</dt>
          <dd className="text-zinc-900 dark:text-zinc-100">
            {name}
            {user?.email && <span className={`block ${muted}`}>{user.email}</span>}
          </dd>
          {p.gateway_order_id && (
            <>
              <dt className={muted}>Order id</dt>
              <dd className="break-all font-mono text-xs text-zinc-900 dark:text-zinc-100">{p.gateway_order_id}</dd>
            </>
          )}
          {p.gateway_payment_id && (
            <>
              <dt className={muted}>Payment id</dt>
              <dd className="break-all font-mono text-xs text-zinc-900 dark:text-zinc-100">{p.gateway_payment_id}</dd>
            </>
          )}
          <dt className={muted}>Paid via</dt>
          <dd className="text-zinc-900 dark:text-zinc-100">
            {p.gateway === "razorpay" ? "Razorpay" : p.gateway === "free" ? "No charge" : "Test (no charge)"}
          </dd>
        </dl>

        <table className="mt-6 w-full text-sm">
          <thead>
            <tr className={`border-b border-zinc-200 text-left dark:border-zinc-800 ${muted}`}>
              <th className="pb-2 font-medium">Item</th>
              <th className="pb-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="text-zinc-900 dark:text-zinc-100">
            <tr>
              <td className="py-2">{p.description}</td>
              <td className="py-2 text-right">{formatPrice(Number(p.amount) + discount)}</td>
            </tr>
            {discount > 0 && (
              <tr className="text-emerald-700 dark:text-emerald-400">
                <td className="py-1">Discount{p.promo_code ? ` (${p.promo_code})` : ""}</td>
                <td className="py-1 text-right">−{formatPrice(discount)}</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-zinc-200 font-semibold text-zinc-900 dark:border-zinc-800 dark:text-zinc-100">
              <td className="pt-2">Total {p.currency ? `(${p.currency})` : ""}</td>
              <td className="pt-2 text-right">{formatPrice(p.amount)}</td>
            </tr>
          </tfoot>
        </table>

        <p className={`mt-6 text-xs ${muted}`}>
          Digital goods, delivered instantly to your Vaasi library.
          {SUPPORT_EMAIL && <> Questions? Write to {SUPPORT_EMAIL} and quote the order id.</>}
        </p>
      </article>
    </div>
  );
}

export default function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const n = Number(id);
  return (
    <ProtectedRoute>
      <Container>
        {Number.isInteger(n) && n > 0 ? (
          <Receipt id={n} />
        ) : (
          <p className={muted}>
            That receipt link isn&apos;t valid. <Link href="/orders" className="underline">Back to orders</Link>
          </p>
        )}
      </Container>
    </ProtectedRoute>
  );
}
