// Currency + number formatting helpers.
//
// The store sells in Indian Rupees (INR). Prices arrive from the Django API as
// decimal *strings* (DRF serializes DecimalField as a string, e.g. "199.00").
// Format every price through these helpers so the symbol, locale grouping
// (Indian system: ₹1,00,000), and rounding stay consistent everywhere — and so
// switching currency later is a one-file change.

/** ISO-4217 code charged at checkout. Keep in sync with PAYMENTS_CURRENCY on
 *  the backend (settings.py). */
export const CURRENCY = "INR";

/** BCP-47 locale used for number grouping. en-IN gives the Indian digit
 *  grouping (1,00,000 rather than 100,000). */
const LOCALE = "en-IN";

const inrFormatter = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: CURRENCY,
  // Most book prices are whole rupees; show paise only when present.
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/**
 * Format a rupee amount for display, e.g. formatPrice("199.00") -> "₹199".
 * Accepts the DRF decimal string or a number. Falls back gracefully to a plain
 * "₹value" if the input isn't a finite number.
 */
export function formatPrice(value: string | number | null | undefined): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return `₹${value ?? 0}`;
  return inrFormatter.format(n);
}

/** Same as formatPrice but always shows two decimal places — handy for totals
 *  and accounting-style figures (e.g. admin revenue). */
export function formatPriceExact(value: string | number | null | undefined): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return `₹${value ?? 0}`;
  return n.toLocaleString(LOCALE, {
    style: "currency",
    currency: CURRENCY,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** Convert a rupee amount to integer paise (Razorpay's smallest unit). Mirrors
 *  payments.to_paise on the backend; used only as a display/sanity helper since
 *  the server is authoritative for the charged amount. */
export function toPaise(value: string | number): number {
  return Math.round(Number(value) * 100);
}
