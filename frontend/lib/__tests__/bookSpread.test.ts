import { describe, expect, it } from "vitest";
import { nextSpreadStart, pageSlot, prevSpreadStart, spreadOf, spreadStart } from "../bookSpread";

describe("book spreads", () => {
  it("shows the cover alone and pairs the rest; an even last page stands alone", () => {
    // 10 pages: 1 | 2-3 … 8-9 | 10
    expect(spreadOf(1, 10)).toEqual([1]);
    expect(spreadOf(2, 10)).toEqual([2, 3]);
    expect(spreadOf(3, 10)).toEqual([2, 3]);
    expect(spreadOf(8, 10)).toEqual([8, 9]);
    expect(spreadOf(10, 10)).toEqual([10]);
  });

  it("pairs the last page with the one before it when the count is odd", () => {
    // 11 pages: 1 | 2-3 … 8-9 | 10-11 (never 10 | 11 on their own)
    expect(spreadOf(9, 11)).toEqual([8, 9]);
    expect(spreadOf(10, 11)).toEqual([10, 11]);
    expect(spreadOf(11, 11)).toEqual([10, 11]);
    expect(spreadOf(110, 111)).toEqual([110, 111]);
    expect(nextSpreadStart(108, 111)).toBe(110);
    expect(nextSpreadStart(110, 111)).toBeNull();
  });

  it("copes with tiny books and out-of-range pages", () => {
    expect(spreadOf(1, 1)).toEqual([1]);
    expect(spreadOf(2, 2)).toEqual([2]);
    expect(spreadOf(0, 10)).toEqual([1]);
    expect(spreadOf(99, 10)).toEqual([10]);
  });

  it("puts pages on the side a printed book would", () => {
    expect(pageSlot(1, 10)).toBe("right");
    expect(pageSlot(2, 10)).toBe("left");
    expect(pageSlot(3, 10)).toBe("right");
    expect(pageSlot(10, 10)).toBe("left");
    expect(pageSlot(11, 11)).toBe("right");
  });

  it("steps a whole spread at a time", () => {
    expect(nextSpreadStart(1, 10)).toBe(2);
    expect(nextSpreadStart(3, 10)).toBe(4);
    expect(nextSpreadStart(8, 10)).toBe(10);
    expect(nextSpreadStart(10, 10)).toBeNull();
    expect(prevSpreadStart(10, 10)).toBe(8);
    expect(prevSpreadStart(5, 10)).toBe(2);
    expect(prevSpreadStart(2, 10)).toBe(1);
    expect(prevSpreadStart(1, 10)).toBeNull();
    expect(spreadStart(7, 10)).toBe(6);
  });
});
