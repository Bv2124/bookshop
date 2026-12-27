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
  validatePromo,
  verifyPayment,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { track } from "@/lib/analytics";
import { formatPrice, priceLabel } from "@/lib/format";
import { normalizePromoCode, percentOff, promoMessage, promoReason } from "@/lib/promo";
import { loadRazorpay, type RazorpaySuccessResponse } from "@/lib/razorpay";
import { MEDIA, mediaOf, type Medium } from "@/lib/resume";
import type { Book, Collection, PaymentConfig, PromoValidation } from "@/lib/types";
import BookCover from "@/components/BookCover";
import Container from "@/components/Container";
import { Alert, btnCta, btnPrimary, btnSecondary, card, input, muted, PageLoader, Spinner } from "@/components/ui";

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
  /** Books only: the formats included (for the "start now" button) and the quiz. */
  media?: Medium[];
  hasQuiz?: boolean;
  bookId?: number;
  /** Collections only, when the reader already owns some of the books: the full
   *  bundle price (``price`` is then the server's prorated price_for_you). */
  fullPrice?: string;
  ownedCount?: number;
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
  // Not an error: the buyer closed the payment window themselves.
  const [payNotice, setPayNotice] = useState<string | null>(null);
  // Our order reference, shown on the success screen (and needed for support).
  const [orderRef, setOrderRef] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // True from the moment Razorpay reports success until the server confirms it.
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState(false);
  // Whether the purchase that just completed was a no-charge test purchase.
  const [wasTest, setWasTest] = useState(false);
  const [config, setConfig] = useState<PaymentConfig | null>(null);
  const confirmingRef = useRef(false);
  // Promo code ("Have a code?"): what the server says it is worth for this item.
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState<PromoValidation | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [promoBusy, setPromoBusy] = useState(false);

  // Which flow is live (real / test / off) — shown before the user clicks Pay.
  useEffect(() => {
    getPaymentConfig()
      .then((c) => {
        setConfig(c);
        // Warm up the Razorpay widget now, so Pay doesn't wait for two network
        // round trips in a row (Doherty). Idempotent; failures retry at Pay.
        if (c?.mode !== "dev" && c?.mode !== "unavailable") loadRazorpay().catch(() => {});
      })
      .catch(() => setConfig(null)); // unknown: let the server decide at checkout
  }, []);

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
            cover: book.cover_thumb ?? book.cover_image,
            itemUrl: `/books/${book.id}`,
            media: mediaOf(book),
            hasQuiz: Boolean(book.has_quiz),
            bookId: book.id,
          });
        } else {
          const c: Collection = await getCollection(target.slug);
          if (c.is_owned || c.is_open) {
            router.replace(`/collections/${c.slug}`);
            return;
          }
          // "Complete the collection": the server's price for this reader, which
          // is exactly what the order will be created for.
          const priceForYou = c.price_for_you ?? c.price;
          const owned = c.owned_count ?? 0;
          const completing = owned > 0 && Number(priceForYou) < Number(c.price);
          if (owned > 0 && Number(priceForYou) <= 0) {
            router.replace(`/collections/${c.slug}`);
            return;
          }
          setSummary({
            title: c.title,
            subtitle: completing
              ? `Complete the collection · you already own ${owned} of ${c.book_count}`
              : `${c.book_count} book${c.book_count === 1 ? "" : "s"} · whole collection`,
            price: priceForYou,
            cover: c.cover_image,
            itemUrl: `/collections/${c.slug}`,
            ...(completing ? { fullPrice: c.price, ownedCount: owned } : {}),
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

  // After a successful payment, show the success panel (start now / quiz / library).
  const targetKind = target?.kind;
  const finish = useCallback(() => {
    track("purchase", { type: targetKind });
    setDone(true);
  }, [targetKind]);

  async function applyPromo(e?: React.FormEvent) {
    e?.preventDefault();
    if (!target || promoBusy) return;
    const code = normalizePromoCode(promoInput);
    if (!code) return;
    setPromoBusy(true);
    setPromoError(null);
    try {
      const quote = await validatePromo({
        code,
        type: target.kind,
        id: target.kind === "book" ? target.id : target.slug,
      });
      setPromo(quote);
      setPayError(null);
      track("promo_applied", { code: quote.code, type: target.kind, discount: Number(quote.discount) });
    } catch (err) {
      setPromo(null);
      if (err instanceof ApiError && err.status === 400) {
        setPromoError(promoMessage(err.fieldErrors.code?.[0], err.message));
      } else if (err instanceof ApiError && err.status === 429) {
        setPromoError("Too many attempts. Please wait a minute and try again.");
      } else {
        setPromoError(err instanceof ApiError ? err.message : "Couldn't check that code. Please try again.");
      }
    } finally {
      setPromoBusy(false);
    }
  }

  function removePromo() {
    setPromo(null);
    setPromoInput("");
    setPromoError(null);
  }

  async function pay() {
    if (!target || !summary) return;
    track("begin_checkout", { type: target.kind });
    setBusy(true);
    setPayError(null);
    setPayNotice(null);
    // Fetch the widget in parallel with creating the order (usually already
    // cached from the preload on mount).
    const widget = loadRazorpay();
    widget.catch(() => {}); // free/dev flows never await it
    try {
      const session = await startCheckout(
        target.kind === "book"
          ? { item_type: "book", book_id: target.id }
          : { item_type: "collection", collection_slug: target.slug },
        promo?.code
      );
      setOrderRef(session.order_id || null);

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
      // One retry: the preload may have failed on a flaky connection.
      const Razorpay = await widget.catch(() => loadRazorpay());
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
            // Neutral, not red: closing the window is a choice, not a failure.
            setPayNotice("Payment not completed — you haven't been charged. You can try again whenever you're ready.");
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
      // The code may have lapsed since it was applied: drop it and say why.
      const reason = err instanceof ApiError ? promoReason(err.fieldErrors.code?.[0]) : null;
      if (reason && err instanceof ApiError) {
        setPromo(null);
        setPromoOpen(true);
        setPromoError(promoMessage(reason, err.message));
        setPayError(null);
      } else {
        setPayError(
          err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Couldn't start checkout."
        );
      }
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
        <PageLoader label="Loading checkout…" />
      </Container>
    );

  // What will actually be charged: the promo-adjusted price when a code is applied.
  const originalFree = Number(summary.price) === 0;
  const finalPrice = promo ? promo.final : summary.price;
  const free = Number(finalPrice) === 0;
  const testMode = !free && config?.mode === "dev";
  const unavailable = !free && config?.mode === "unavailable";
  const off = promo ? percentOff(promo.original, promo.discount) : null;

  if (done) {
    // The reader for the first format owned (read > listen > watch); a collection
    // has no single reader, so its primary action opens the collection.
    const startMedium = summary.media?.[0] ?? null;
    const start = startMedium && summary.bookId ? MEDIA[startMedium] : null;
    const startLabel = startMedium === "read" ? "reading" : startMedium === "listen" ? "listening" : "watching";
    return (
      <Container>
        <div className={`${card} anim-fade-up mx-auto max-w-md p-8 text-center`} role="status">
          <div style={{ animationDelay: "150ms" }} className="anim-pop mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300" aria-hidden="true">
            ✓
          </div>
          <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
            {free ? "It's yours" : wasTest ? "Test purchase complete" : "Payment successful"}
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {wasTest && "No money was charged. "}
            {promo && !originalFree && `Code ${promo.code} saved you ${priceLabel(promo.discount)}. `}
            “{summary.title}” is now in your library.
          </p>
          {(orderRef && !free) || (user.email && !free) ? (
            <div className="mt-4 rounded-lg bg-zinc-50 px-4 py-3 text-left text-sm dark:bg-zinc-800/60">
              {orderRef && !free && (
                <p className="flex flex-wrap items-center justify-between gap-2 text-zinc-700 dark:text-zinc-300">
                  <span>Order reference</span>
                  <code className="break-all font-mono text-xs text-zinc-900 dark:text-zinc-100">{orderRef}</code>
                </p>
              )}
              {user.email && !free && !wasTest && (
                <p className={`mt-1 text-xs ${muted}`}>
                  Receipt sent to <span className="font-medium">{user.email}</span>.
                </p>
              )}
            </div>
          ) : null}
          <div className="mt-6 flex flex-col gap-2">
            {start && summary.bookId ? (
              <Link href={`${start.href}/${summary.bookId}`} className={btnPrimary}>
                <span aria-hidden="true">{start.icon}</span> Start {startLabel} now
              </Link>
            ) : (
              <Link href={summary.itemUrl} className={btnPrimary}>
                {target?.kind === "collection" ? "Open the collection" : "View the book"} →
              </Link>
            )}
            {summary.hasQuiz && summary.bookId && (
              <Link href={`/books/${summary.bookId}/quiz`} className={btnSecondary}>
                <span aria-hidden="true">🧠</span> Take the quiz
              </Link>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Link href="/library" className={btnSecondary}>
                Go to library
              </Link>
              <Link href="/orders" className={btnSecondary}>
                View orders
              </Link>
            </div>
          </div>
        </div>
      </Container>
    );
  }

  return (
    <Container>
      <div className="mx-auto max-w-md">
        <div className="anim-fade-up">
        <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">Checkout</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          {free ? "Review your order — there's nothing to pay." : "Review your order and pay securely."}
        </p>
        </div>

        {/* Order summary, promo code, notices and the pay button form one card,
            so the whole order reads as a single block. */}
        <div className={`${card} anim-fade-up mt-5 p-5`} style={{ animationDelay: "60ms" }}>
          <div className="flex gap-4">
            <div className="h-24 w-16 shrink-0 overflow-hidden rounded-md shadow-sm">
              {summary.cover ? (
                <img src={summary.cover} alt="" width={64} height={96} decoding="async" className="h-full w-full object-cover" />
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
            {summary.fullPrice && (
              <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                <dt>Full bundle price</dt>
                <dd className="line-through">{formatPrice(summary.fullPrice)}</dd>
              </div>
            )}
            {summary.fullPrice && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                <dt>
                  {summary.ownedCount} book{summary.ownedCount === 1 ? "" : "s"} you already own
                </dt>
                <dd>−{formatPrice(Number(summary.fullPrice) - Number(summary.price))}</dd>
              </div>
            )}
            <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
              <dt>{promo ? "Original price" : "Subtotal"}</dt>
              <dd className={promo ? "line-through" : undefined}>{priceLabel(summary.price)}</dd>
            </div>
            {promo && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                <dt>
                  Discount ({promo.code}
                  {off ? ` · ${off}% off` : ""})
                </dt>
                <dd>−{priceLabel(promo.discount)}</dd>
              </div>
            )}
            <div className="flex justify-between border-t border-zinc-100 dark:border-zinc-800 pt-2 text-base font-semibold text-zinc-900 dark:text-zinc-100">
              <dt>Total</dt>
              <dd>{priceLabel(finalPrice)}</dd>
            </div>
          </dl>

        {/* Promo code: collapsed until asked for; only on priced items */}
        {!originalFree && (
          <div className="mt-4 border-t border-zinc-100 pt-4 dark:border-zinc-800">
            {promo ? (
              <div
                role="status"
                className="flex items-center justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200"
              >
                <span>
                  <span aria-hidden="true">🏷️</span> <strong>{promo.code}</strong> applied
                  {promo.description ? ` — ${promo.description}` : ""}
                </span>
                <button
                  type="button"
                  onClick={removePromo}
                  className="shrink-0 font-medium underline underline-offset-2"
                  aria-label={`Remove code ${promo.code}`}
                >
                  Remove
                </button>
              </div>
            ) : promoOpen ? (
              <form onSubmit={applyPromo} className="space-y-2" noValidate>
                <label htmlFor="promo-code" className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  Promo code
                </label>
                <div className="flex gap-2">
                  <input
                    id="promo-code"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value)}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    maxLength={40}
                    aria-invalid={promoError ? true : undefined}
                    aria-describedby={promoError ? "promo-error" : undefined}
                    className={input}
                  />
                  <button type="submit" className={btnSecondary} disabled={promoBusy || !promoInput.trim()}>
                    {promoBusy ? <Spinner /> : "Apply"}
                  </button>
                </div>
                {promoError && (
                  <p id="promo-error" role="alert" className="text-sm text-red-700 dark:text-red-300">
                    {promoError}
                  </p>
                )}
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setPromoOpen(true)}
                aria-expanded={false}
                className="text-sm font-medium text-zinc-700 underline underline-offset-2 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white"
              >
                Have a code?
              </button>
            )}
          </div>
        )}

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
        {payNotice && !payError && (
          <div className="mt-4" role="status">
            <Alert kind="info">{payNotice}</Alert>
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
          className={`${btnCta} mt-5 w-full`}
          disabled={busy || confirming || unavailable}
        >
          {busy || confirming ? (
            <span className="inline-flex items-center gap-2">
              <Spinner />
              {confirming ? "Confirming payment…" : free || testMode ? "Processing…" : "Opening secure payment…"}
            </span>
          ) : free ? (
            "Get it free"
          ) : testMode ? (
            "Complete test purchase"
          ) : (
            `Pay ${priceLabel(finalPrice)}`
          )}
        </button>

        {!free && !testMode && (
          <p className={`mt-3 text-center text-xs ${muted}`}>
            Payments are processed securely by Razorpay. You can pay by UPI, card,
            net-banking, or wallet.
          </p>
        )}
        </div>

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
          <PageLoader label="Loading checkout…" />
        </Container>
      }
    >
      <CheckoutInner />
    </Suspense>
  );
}
