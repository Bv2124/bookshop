"use client";

// Order history ("receipts"): every payment attempt for the signed-in user,
// newest first, with the gateway order id support will ask for.

import { useEffect, useState } from "react";
import Link from "next/link";
import { getPayments } from "@/lib/api";
import type { Payment } from "@/lib/types";
import { formatPrice } from "@/lib/format";
import ProtectedRoute from "@/components/ProtectedRoute";
import Container from "@/components/Container";
import { Alert, Badge, btnPrimary, card, muted, Spinner } from "@/components/ui";

const STATUS: Record<Payment["status"], { label: string; tone: "green" | "red" | "zinc" }> = {
  paid: { label: "Paid", tone: "green" },
  created: { label: "Pending", tone: "zinc" },
  failed: { label: "Failed", tone: "red" },
  refunded: { label: "Refunded", tone: "zinc" },
};

const dateFmt = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

function OrderList() {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getPayments()
      // Sort client-side so the order never depends on the API's default.
      .then((rows) =>
        setPayments(
          [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
        )
      )
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading)
    return (
      <div className={`flex items-center gap-2 py-12 ${muted}`}>
        <Spinner /> Loading your orders…
      </div>
    );
  if (error) return <Alert>{error}</Alert>;
  if (payments.length === 0)
    return (
      <div className={`${card} p-10 text-center`}>
        <p className={muted}>You haven&apos;t placed any orders yet.</p>
        <Link href="/books" className={`${btnPrimary} mt-4`}>
          Browse the store
        </Link>
      </div>
    );

  return (
    <ul className="space-y-3">
      {payments.map((p) => {
        const status = STATUS[p.status] ?? { label: p.status, tone: "zinc" as const };
        return (
          <li key={p.id} className={`${card} flex flex-col gap-2 p-4 sm:flex-row sm:items-center`}>
            <div className="min-w-0 flex-1">
              <p className="font-medium text-zinc-900 dark:text-zinc-100">{p.description}</p>
              <p className={`text-sm ${muted}`}>
                <time dateTime={p.created_at}>{dateFmt.format(new Date(p.created_at))}</time>
                {p.gateway === "free" && " · Free"}
              </p>
              {p.gateway_order_id && (
                <p className={`mt-1 break-all font-mono text-xs ${muted}`}>
                  <span className="sr-only">Order id: </span>
                  {p.gateway_order_id}
                </p>
              )}
            </div>
            <div className="flex items-center gap-3 sm:flex-col sm:items-end sm:gap-1">
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {formatPrice(p.amount)}
              </span>
              <Badge tone={status.tone}>{status.label}</Badge>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export default function OrdersPage() {
  return (
    <ProtectedRoute>
      <Container>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
          Orders
        </h1>
        <p className={`mb-6 mt-1 text-sm ${muted}`}>
          Your purchases and payment attempts. Quote the order id if you{" "}
          <Link href="/contact" className="underline underline-offset-2">contact support</Link>.
        </p>
        <OrderList />
      </Container>
    </ProtectedRoute>
  );
}
