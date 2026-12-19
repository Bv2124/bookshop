import { describe, expect, it } from "vitest";
import { barWidth, formatRate, funnelIsEmpty, funnelLabel } from "../funnel";

describe("funnel helpers", () => {
  it("formats rates", () => {
    expect(formatRate(0.1234)).toBe("12.3%");
    expect(formatRate(1)).toBe("100%");
    expect(formatRate(0)).toBe("0%");
    expect(formatRate(null)).toBe("—");
    expect(formatRate(NaN)).toBe("—");
  });
  it("labels steps", () => {
    expect(funnelLabel("view_book")).toBe("Viewed a book");
    expect(funnelLabel("some_step")).toBe("some step");
  });
  it("scales bars", () => {
    expect(barWidth(50, 100)).toBe(50);
    expect(barWidth(1, 1000)).toBe(2);
    expect(barWidth(0, 10)).toBe(0);
    expect(barWidth(5, 0)).toBe(0);
  });
  it("detects empty funnels", () => {
    expect(funnelIsEmpty([{ visitors: 0 }, { visitors: 0 }])).toBe(true);
    expect(funnelIsEmpty([{ visitors: 0 }, { visitors: 2 }])).toBe(false);
  });
});
