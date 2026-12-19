// Promo-code helpers: reason codes from the server -> friendly copy, and the
// price breakdown shown at checkout.

import type { PromoReason } from "./types";

const COPY: Record<PromoReason, string> = {
  invalid: "That code isn't valid. Check the spelling and try again.",
  not_started: "That code isn't active yet. Please try again later.",
  expired: "That code has expired.",
  used_up: "That code has reached its usage limit.",
  not_applicable: "That code doesn't apply to this item.",
  already_used: "You've already used that code.",
  min_amount: "This order is below the minimum amount for that code.",
};

const REASONS = Object.keys(COPY) as PromoReason[];

/** Normalise a reason from the validate endpoint (`invalid`) or the checkout
 *  endpoint (`promo_invalid`); null when it is not a promo reason at all. */
export function promoReason(code: string | null | undefined): PromoReason | null {
  if (!code) return null;
  const bare = code.replace(/^promo_/, "");
  return REASONS.find((r) => r === bare) ?? null;
}

/** Friendly copy for a promo failure; `fallback` (e.g. the server's own message) is
 *  used for unknown reasons. */
export function promoMessage(code: string | null | undefined, fallback = COPY.invalid): string {
  const reason = promoReason(code);
  return reason ? COPY[reason] : fallback;
}

/** Promo codes are case-insensitive and have no spaces. */
export function normalizePromoCode(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

/** Whole-number "40% off" for a discount, or null when there is nothing to show. */
export function percentOff(original: string | number, discount: string | number): number | null {
  const o = Number(original);
  const d = Number(discount);
  if (!Number.isFinite(o) || !Number.isFinite(d) || o <= 0 || d <= 0) return null;
  return Math.min(100, Math.round((d / o) * 100));
}
