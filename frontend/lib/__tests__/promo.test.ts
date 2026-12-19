import { describe, expect, it } from "vitest";
import { normalizePromoCode, percentOff, promoMessage, promoReason } from "../promo";

describe("promo reasons", () => {
  it("maps validate and checkout codes to friendly copy", () => {
    for (const code of ["invalid", "not_started", "expired", "used_up", "not_applicable", "already_used", "min_amount"]) {
      expect(promoReason(code)).toBe(code);
      expect(promoReason(`promo_${code}`)).toBe(code);
      expect(promoMessage(code)).not.toMatch(/_/);
    }
    expect(promoMessage("expired")).toBe("That code has expired.");
    expect(promoMessage("promo_already_used")).toMatch(/already used/);
  });

  it("falls back for unknown reasons", () => {
    expect(promoReason("email_not_verified")).toBeNull();
    expect(promoMessage("weird", "Server says no")).toBe("Server says no");
    expect(promoMessage(undefined)).toMatch(/isn't valid/);
  });

  it("normalises codes", () => {
    expect(normalizePromoCode(" welcome 20 ")).toBe("WELCOME20");
  });
});

describe("percentOff", () => {
  it("rounds to whole percent", () => {
    expect(percentOff("80.00", "20.00")).toBe(25);
    expect(percentOff("99.00", "33.00")).toBe(33);
    expect(percentOff("50", "50")).toBe(100);
  });
  it("is null when there is no discount", () => {
    expect(percentOff("80", "0")).toBeNull();
    expect(percentOff("0", "5")).toBeNull();
    expect(percentOff("x", "5")).toBeNull();
  });
});
