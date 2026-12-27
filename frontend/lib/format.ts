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

const inrWhole = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: CURRENCY,
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const inrPaise = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: CURRENCY,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Format a rupee amount for display, e.g. formatPrice("199.00") -> "₹199",
 * formatPrice("16.5") -> "₹16.50". Whole rupees drop the decimals; anything with
 * paise always shows two places, so "₹16.5" never sits next to "₹4.99".
 * Accepts the DRF decimal string or a number. Falls back gracefully to a plain
 * "₹value" if the input isn't a finite number.
 */
export function formatPrice(value: string | number | null | undefined): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return `₹${value ?? 0}`;
  const whole = Math.abs(n - Math.round(n)) < 0.005;
  return whole ? inrWhole.format(n) : inrPaise.format(n);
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

/**
 * Price as shown on a Buy button or card: "Free" for a ₹0 item (the backend
 * grants these without a payment), otherwise the same as formatPrice.
 */
export function priceLabel(value: string | number | null | undefined): string {
  return Number(value) === 0 ? "Free" : formatPrice(value);
}

/**
 * Human length for audio/video, e.g. 2880 -> "48 min", 18720 -> "5 h 12 min".
 * Returns "" when the duration is unknown (null/undefined/NaN) or zero, so
 * callers can render it conditionally without their own guard.
 */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return "";
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 1) return "1 min";
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

/** "4.6 (128 reviews)" / "4.6 (1 review)"; just the rating when nobody has reviewed. */
export function ratingLabel(average: number | null | undefined, reviews: number | null | undefined): string {
  if (average == null) return "";
  const base = String(Math.round(average * 10) / 10);
  const n = reviews ?? 0;
  return n > 0 ? `${base} (${n} ${n === 1 ? "review" : "reviews"})` : `${base} / 5`;
}

/** Below this many readers a count looks lonely rather than reassuring. */
export const MIN_READERS_SHOWN = 3;

/** "128 readers", or "" until the number is worth showing. */
export function readersLabel(count: number | null | undefined): string {
  const n = count ?? 0;
  return n >= MIN_READERS_SHOWN ? `${n.toLocaleString("en-IN")} readers` : "";
}

/** Trim to a single line of at most `max` characters, cutting at a word edge. */
export function truncateText(text: string | null | undefined, max = 155): string {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const edge = cut.lastIndexOf(" ");
  return `${(edge > max * 0.6 ? cut.slice(0, edge) : cut).replace(/[\s,.;:!-]+$/, "")}…`;
}
