import { describe, expect, it } from "vitest";
import { formatDuration, formatPrice, priceLabel } from "../format";

// Intl may emit non-breaking spaces; compare on normalised strings.
const norm = (s: string) => s.replace(/\s/g, " ");

describe("formatPrice", () => {
  it("formats rupees with Indian grouping and no needless paise", () => {
    expect(norm(formatPrice("199.00"))).toBe("₹199");
    expect(norm(formatPrice(100000))).toBe("₹1,00,000");
    expect(norm(formatPrice("49.50"))).toBe("₹49.5");
  });

  it("falls back for non-numeric input", () => {
    expect(formatPrice("abc")).toBe("₹abc");
  });
});

describe("priceLabel", () => {
  it("says Free for zero", () => {
    expect(priceLabel("0.00")).toBe("Free");
    expect(priceLabel(0)).toBe("Free");
  });

  it("formats any other price", () => {
    expect(norm(priceLabel("199.00"))).toBe("₹199");
  });
});

describe("formatDuration", () => {
  it.each([
    [null, ""],
    [undefined, ""],
    [0, ""],
    [Number.NaN, ""],
    [20, "1 min"],
    [2880, "48 min"],
    [3600, "1 h"],
    [18720, "5 h 12 min"],
  ])("formatDuration(%j) is %j", (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });
});
