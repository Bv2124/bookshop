import { describe, expect, it } from "vitest";
import { isFree, isSameSet, underPrice, uniqueBooks, worthShowing } from "../homeShelves";
import type { Book } from "../types";

const book = (id: number, price = "9.99"): Book => ({ id, price }) as Book;

describe("isFree", () => {
  it("treats 0 / 0.00 as free and anything else as paid", () => {
    expect(isFree(book(1, "0.00"))).toBe(true);
    expect(isFree(book(1, "0"))).toBe(true);
    expect(isFree(book(1, "0.01"))).toBe(false);
  });
});

describe("uniqueBooks", () => {
  it("de-duplicates by id and keeps the first occurrence", () => {
    const a = book(1, "1.00");
    const dup = book(1, "2.00");
    const out = uniqueBooks([a, book(2)], [dup, book(3)]);
    expect(out.map((b) => b.id)).toEqual([1, 2, 3]);
    expect(out[0]).toBe(a);
  });
});

describe("isSameSet / worthShowing", () => {
  it("ignores order", () => {
    expect(isSameSet([book(1), book(2)], [book(2), book(1)])).toBe(true);
    expect(isSameSet([book(1)], [book(1), book(2)])).toBe(false);
    expect(isSameSet([book(1), book(2)], [book(1), book(3)])).toBe(false);
  });

  it("hides empty shelves and exact repeats, keeps overlapping ones", () => {
    const all = [book(1), book(2), book(3)];
    expect(worthShowing([], all)).toBe(false);
    expect(worthShowing([...all].reverse(), all)).toBe(false);
    expect(worthShowing([book(1), book(2)], all)).toBe(true);
    expect(worthShowing(all)).toBe(true);
  });
});

describe("underPrice", () => {
  it("excludes free books and anything over the cap, cheapest first", () => {
    const out = underPrice([book(1, "0"), book(2, "9.99"), book(3, "5.49"), book(4, "10.49")], 10);
    expect(out.map((b) => b.id)).toEqual([3, 2]);
  });
});
