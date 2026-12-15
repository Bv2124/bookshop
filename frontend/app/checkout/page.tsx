"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ApiError,
  getBook,
  getCollection,
  getPaymentConfig,
  isNotFound,
  startCheckout,
  verifyPayment,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { priceLabel } from "@/lib/format";
import { loadRazorpay, type RazorpaySuccessResponse } from "@/lib/razorpay";
import type { Book, Collection, PaymentConfig } from "@/lib/types";
import BookCover from "@/components/BookCover";
import Container from "@/components/Container";
import { Alert, btnPrimary, btnSecondary, card, muted, Spinner } from "@/components/ui";

/* eslint-disable @next/next/no-img-element */

// What we're buying: a single book (by numeric id) or a whole collection (by
// slug). Parsed from the query string set by BuyButton / the collection page.
type Target =
  | { kind: "book"; id: number }
  | { kind: "collection"; slug: string };

function parseTarget(params: URLSearchParams): Target | null {
  const type = params.get("type");
  if (type === "book") {
    const id = Number(params.get("id"));
    return Number.isFinite(id) && id > 0 ? { kind: "book", id } : null;
  }
  if (type === "collection") {
    const slug = params.get("slug");
    return slug ? { kind: "collection", slug } : null;
  }
  return null;
}

/** A small line-item summary of what the user is about to pay for. */
interface Summary {
  title: string;
  subtitle: string;
  price: string;
  cover: string | null;
  itemUrl: string; // where to send the buyer once they own it
}

function CheckoutInner() {
  const params = useSearchParams();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const target = parseTarget(params);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  // A node, not a string: confirmation failures carry a "contact us" link.
  const [payError, setPayError] = useState<React.ReactNode>(null);
  const [busy, setBusy] = useState(false);
  // True from the moment Razorpay reports success until the server confirms it.
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState(false);
  // Whether the purchase that just completed was a no-charge test purchase.
  const [wasTest, setWasTest] = useState(false);
  const [config, setConfig] = useState<PaymentConfig | null>(null);
  const confirmingRef = useRef(false);
  const redirectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Which flow is live (real / test / off) — shown before the user clicks Pay.
  useEffect(() => {
    getPaymentConfig()
      .then(setConfig)
      .catch(() => setConfig(null)); // unknown: let the server decide at checkout
  }, []);

  // Don't navigate after the page has been left.
  useEffect(
    () => () => {
      if (redirectTimer.current) clearTimeout(redirectTimer.current);
    },
    []
  );

  // Send unauthenticated users to login, returning here (with query) afterwards.
  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      const here = `/checkout?${params.toString()}`;
      router.replace(`/login?next=${encodeURIComponent(here)}`);
    }
  }, [authLoading, user, params, router]);

  // Load the item being purchased so we can show an order summary.
  useEffect(() => {
    if (!target) return; // reported below, during render
    const load = async () => {
      try {
        if (target.kind === "book") {
          const book: Book = await getBook(target.id);
          if (book.is_owned) {
            router.replace(`/books/${book.id}`);
            return;
          }
          if (!book.in_stock) {
            // The server would refuse the order anyway (unavailable_item).
            setFetchError("This book is currently unavailable.");
            return;
          }
          setSummary({
            title: book.title,
            subtitle: book.author_name ? `by ${book.author_name}` : "",
            price: book.price,
            cover: book.cover_image,
            itemUrl: `/books/${book.id}`,
          });
        } else {
          const c: Collection = await getCollection(target.slug);
          if (c.is_owned || c.is_open) {
            router.replace(`/collections/${c.slug}`);
            return;
          }
          setSummary({
            title: c.title,
            subtitle: `${c.book_count} book${c.book_count === 1 ? "" : "s"} · whole collection`,
            price: c.price,
            cover: c.cover_image,
            itemUrl: `/collections/${c.slug}`,
          });
        }
      } catch (err) {
        setFetchError(
          isNotFound(err)
            ? "This item doesn't exist any more."
            : err instanceof ApiError && err.status === 0
              ? err.message
              : "Couldn't load this item. It may no longer be available."
        );
      }
    };
    load();
    // target is derived from params; depend on the stable query string.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.toString()]);

  const loadError = target
    ? fetchError
    : "Nothing to check out — the link is missing an item.";

  // After a successful payment, head to the item so the buyer can read it.
  const finish = useCallback(() => {
    setDone(true);
    if (summary) {
      redirectTimer.current = setTimeout(() => router.replace(summary.itemUrl), 1200);
    }
  }, [router, summary]);

  async function pay() {
    if (!target || !summary) return;
    setBusy(true);
    setPayError(null);
    try {
      const session = await startCheckout(
        target.kind === "book"
          ? { item_type: "book", book_id: target.id }
          : { item_type: "collection", collection_slug: target.slug }
      );

      if (session.provider === "free") {
        // A ₹0 item: the server has already granted it — nothing to confirm.
        finish();
        return;
      }

      if (session.provider === "dev") {
        // Developer flow: no real gateway configured. Confirm directly.
        await verifyPayment({ order_id: session.order_id, dev: true });
        setWasTest(true);
        finish();
        return;
      }

      // Live Razorpay flow.
      const Razorpay = await loadRazorpay();
      const rzp = new Razorpay({
        key: session.key_id!,
        amount: session.amount,
        currency: session.currency,
        name: session.name ?? "Vaasi",
        description: session.description,
        order_id: session.order_id,
        prefill: session.prefill,
        theme: { color: "#18181b" },
        handler: async (resp: RazorpaySuccessResponse) => {
          confirmingRef.current = true;
          setConfirming(true);
          try {
            await verifyPayment({
              razorpay_order_id: resp.razorpay_order_id,
              razorpay_payment_id: resp.razorpay_payment_id,
              razorpay_signature: resp.razorpay_signature,
            });
            finish();
          } catch (err) {
            // The money may have moved even though verification failed.
            const offline = err instanceof ApiError && err.status === 0;
            setPayError(
              offline ? (
                <>
                  We couldn&apos;t reach our server to confirm your payment.{" "}
                  <strong>Please don&apos;t pay again</strong> — your access appears
                  automatically once the payment is confirmed. Check{" "}
                  <Link href="/orders" className="font-medium underline">
                    your orders
                  </Link>{" "}
                  in a minute, or{" "}
                  <Link href="/contact" className="font-medium underline">
                    contact us
                  </Link>
                  .
                </>
              ) : (
                <>
                  {err instanceof ApiError
                    ? err.message
                    : "We couldn't confirm your payment."}{" "}
                  If you were charged,{" "}
                  <Link href="/contact" className="font-medium underline">
                    contact us
                  </Link>{" "}
                  — don&apos;t pay again.
                </>
              )
            );
          } finally {
            confirmingRef.current = false;
            setConfirming(false);
            setBusy(false);
          }
        },
        modal: {
          ondismiss: () => {
            // Razorpay can close the modal right after success; the handler
            // owns the state from then on.
            if (confirmingRef.current) return;
            setBusy(false);
            setPayError("Payment cancelled.");
          },
        },
      });
      rzp.on("payment.failed", (resp: unknown) => {
        const description = (resp as { error?: { description?: string } })?.error?.description;
        setPayError(description || "The payment failed. You haven't been charged — please try again.");
        setBusy(false);
      });
      rzp.open();
    } catch (err) {
      setPayError(err instanceof ApiError ? err.message : "Couldn't start checkout.");
      setBusy(false);
    }
  }

  if (loadError)
    return (
      <Container className="space-y-4">
        <Alert>{loadError}</Alert>
        <Link href="/books" className={btnSecondary}>
          ← Back to store
        </Link>
      </Container>
    );

  if (authLoading || !user || !summary)
    return (
      <Container>
        <div className="flex items-center gap-2 py-16 text-zinc-500 dark:text-zinc-400">
          <Spinner /> Loading checkout…
        </div>
      </Container>
    );

  const free = Number(summary.price) === 0;
  const testMode = !free && config?.mode === "dev";
  const unavailable = !free && config?.mode === "unavailable";

  if (done)
    return (
      <Container>
        <div className={`${card} mx-auto max-w-md p-8 text-center`}>
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300" aria-hidden="true">
            ✓
          </div>
          <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
            {free ? "It's yours" : wasTest ? "Test purchase complete" : "Payment successful"}
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {wasTest && "No money was charged. "}
            “{summary.title}” is now in your library. Taking you there…
          </p>
          <Link href={summary.itemUrl} className={`${btnPrimary} mt-5`}>
            Continue →
          </Link>
        </div>
      </Container>
    );

  return (
    <Container>
      <div className="mx-auto max-w-md">
        <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">Checkout</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          {free ? "Review your order — there's nothing to pay." : "Review your order and pay securely."}
        </p>

        {/* Order summary */}
        <div className={`${card} mt-5 p-5`}>
          <div className="flex gap-4">
            <div className="h-24 w-16 shrink-0 overflow-hidden rounded-md shadow-sm">
              {summary.cover ? (
                <img src={summary.cover} alt="" className="h-full w-full object-cover" />
              ) : (
                <BookCover src={null} title={summary.title} className="h-full w-full" />
              )}
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-zinc-900 dark:text-zinc-100">{summary.title}</p>
              {summary.subtitle && (
                <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">{summary.subtitle}</p>
              )}
            </div>
          </div>

          <dl className="mt-5 space-y-2 border-t border-zinc-100 dark:border-zinc-800 pt-4 text-sm">
            <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
              <dt>Subtotal</dt>
              <dd>{priceLabel(summary.price)}</dd>
            </div>
            <div className="flex justify-between border-t border-zinc-100 dark:border-zinc-800 pt-2 text-base font-semibold text-zinc-900 dark:text-zinc-100">
              <dt>Total</dt>
              <dd>{priceLabel(summary.price)}</dd>
            </div>
          </dl>
        </div>

        {testMode && (
          <div
            role="note"
            className="mt-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200"
          >
            TEST MODE — no real payment will be taken. This only unlocks the item on this server.
          </div>
        )}
        {unavailable && (
          <div className="mt-4">
            <Alert>Online payments are unavailable right now. Please try again later.</Alert>
          </div>
        )}

        {payError && (
          <div className="mt-4" role="alert">
            <Alert>{payError}</Alert>
          </div>
        )}

        {confirming && (
          <div className="mt-4" role="status">
            <Alert kind="info">
              <span className="inline-flex items-center gap-2">
                <Spinner /> Confirming your payment… please don&apos;t close this page.
              </span>
            </Alert>
          </div>
        )}

        <button
          type="button"
          onClick={pay}
          className={`${btnPrimary} mt-5 w-full`}
          disabled={busy || confirming || unavailable}
        >
          {busy || confirming ? (
            <Spinner />
          ) : free ? (
            "Get it free"
          ) : testMode ? (
            "Complete test purchase"
          ) : (
            `Pay ${priceLabel(summary.price)}`
          )}
        </button>

        {!free && !testMode && (
          <p className={`mt-3 text-center text-xs ${muted}`}>
            Payments are processed securely by Razorpay. You can pay by UPI, card,
            net-banking, or wallet.
          </p>
        )}

        <div className="mt-4 text-center">
          <Link href={summary.itemUrl} className="text-sm text-zinc-500 dark:text-zinc-400 hover:underline">
            ← Cancel
          </Link>
        </div>
      </div>
    </Container>
  );
}

export default function CheckoutPage() {
  // useSearchParams requires a Suspense boundary during static rendering.
  return (
    <Suspense
      fallback={
        <Container>
          <div className="flex items-center gap-2 py-16 text-zinc-500 dark:text-zinc-400">
            <Spinner /> Loading checkout…
          </div>
        </Container>
      }
    >
      <CheckoutInner />
    </Suspense>
  );
}
