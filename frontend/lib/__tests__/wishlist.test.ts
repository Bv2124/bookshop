import { describe, expect, it } from "vitest";
import { withWishlistFlag } from "../wishlist";

const b = (id: number, w = false) => ({ id, title: `B${id}`, in_wishlist: w });

describe("withWishlistFlag", () => {
  it("flips a single book", () => {
    expect(withWishlistFlag(b(1), "/books/1/", 1, true)).toMatchObject({ in_wishlist: true });
    const other = b(2);
    expect(withWishlistFlag(other, "/books/2/", 1, true)).toBe(other);
  });

  it("flips rows in a page and in related books", () => {
    const page = { count: 2, results: [b(1), { ...b(2), related_books: [b(1)] }] };
    const out = withWishlistFlag(page, "/books/?page=1", 1, true) as any;
    expect(out.results[0].in_wishlist).toBe(true);
    expect(out.results[1].related_books[0].in_wishlist).toBe(true);
  });

  it("removes from the wishlist page and fixes the count", () => {
    const page = { count: 2, results: [b(1, true), b(2, true)] };
    const out = withWishlistFlag(page, "/wishlist/", 1, false) as any;
    expect(out.results.map((r: any) => r.id)).toEqual([2]);
    expect(out.count).toBe(1);
  });

  it("returns unrelated payloads untouched", () => {
    const x = { hello: 1 };
    expect(withWishlistFlag(x, "/books/", 1, true)).toBe(x);
  });
});
