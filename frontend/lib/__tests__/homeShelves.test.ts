import { describe, expect, it } from "vitest";
import {
  distributeShelves,
  fullShelf,
  isFree,
  MIN_SHELF_BOOKS,
  isSameSet,
  isVideoOnly,
  pickStarters,
  underPrice,
  uniqueBooks,
  worthShowing,
} from "../homeShelves";
import type { Book } from "../types";

const book = (id: number, price = "9.99"): Book => ({ id, price }) as Book;

describe("isFree", () => {
  it("treats 0 / 0.00 as free and anything else as paid", () => {
    expect(isFree(book(1, "0.00"))).toBe(true);
    expect(isFree(book(1, "0"))).toBe(true);
    expect(isFree(book(1, "0.01"))).toBe(false);
  });
});

describe("fullShelf", () => {
  it("hides a shelf with fewer than MIN_SHELF_BOOKS distinct books", () => {
    expect(MIN_SHELF_BOOKS).toBe(4);
    expect(fullShelf([book(1), book(2), book(3)])).toEqual([]);
    // Duplicates don't count towards the minimum.
    expect(fullShelf([book(1), book(2), book(3), book(3)])).toEqual([]);
    const four = [book(1), book(2), book(3), book(4)];
    expect(fullShelf(four)).toBe(four);
    expect(fullShelf([book(1), book(2)], 2)).toHaveLength(2);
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

describe("distributeShelves", () => {
  const b = (id: number, over: Partial<Book> = {}): Book =>
    ({ id, price: "9.99", has_pdf: true, has_audio: false, has_video: false, ...over }) as Book;
  const range = (from: number, to: number, over: Partial<Book> = {}) =>
    Array.from({ length: to - from + 1 }, (_, i) => b(from + i, over));

  it("gives each row its own books, narrow rows first", () => {
    const audio = range(1, 4, { has_audio: true });
    const rows = distributeShelves(
      [
        { key: "newArrivals", books: [...audio, ...range(5, 12)] },
        { key: "audiobooks", books: audio },
      ],
      ["audiobooks", "newArrivals"],
    );
    expect(rows.audiobooks.map((x) => x.id)).toEqual([1, 2, 3, 4]);
    expect(rows.newArrivals.map((x) => x.id)).toEqual([5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("tops a starved row back up with repeats rather than leaving it nearly empty", () => {
    const rows = distributeShelves(
      [
        { key: "a", books: range(1, 6) },
        { key: "b", books: range(1, 6) },
      ],
      ["a", "b"],
      { minSize: 3 },
    );
    expect(rows.a).toHaveLength(6);
    expect(rows.b.map((x) => x.id)).toEqual([1, 2, 3]);
  });

  it("never puts one book on more than two rows, even to top a row up", () => {
    const rows = distributeShelves(
      [
        { key: "a", books: range(1, 4) },
        { key: "b", books: range(1, 4) },
        { key: "c", books: [...range(1, 4), ...range(10, 11)] },
      ],
      ["a", "b", "c"],
      { minSize: 4 },
    );
    expect(rows.b.map((x) => x.id)).toEqual([1, 2, 3, 4]);
    // 1–4 are already on two rows: c keeps only its own books, short as that is.
    expect(rows.c.map((x) => x.id)).toEqual([10, 11]);
    const count = new Map<number, number>();
    for (const r of Object.values(rows)) for (const x of r) count.set(x.id, (count.get(x.id) ?? 0) + 1);
    expect(Math.max(...count.values())).toBe(2);
  });

  it("keeps video-only titles off rows that ask for it, and caps row length", () => {
    const film = b(99, { has_pdf: false, has_video: true });
    expect(isVideoOnly(film)).toBe(true);
    expect(isVideoOnly(b(1, { has_video: true }))).toBe(false);
    const rows = distributeShelves(
      [
        { key: "read", books: [film, ...range(1, 20)], noVideoOnly: true },
        { key: "video", books: [film] },
      ],
      ["read", "video"],
      { maxSize: 10 },
    );
    expect(rows.read.some((x) => x.id === 99)).toBe(false);
    expect(rows.read).toHaveLength(10);
    expect(rows.video.map((x) => x.id)).toEqual([99]);
  });
});

describe("pickStarters", () => {
  const b = (id: number, over: Partial<Book> = {}): Book =>
    ({ id, price: "9.99", has_pdf: false, has_sample: false, ...over }) as Book;

  it("mixes formats, prefers free titles and never repeats a book", () => {
    const books = [
      b(1, { has_pdf: true, has_sample: true }),
      b(2, { has_pdf: true, has_sample: true, price: "0.00" }),
      b(3, { preview_media: ["audio"] }),
      b(4, { preview_media: ["video"] }),
      b(5),
    ];
    const out = pickStarters(books, 6);
    expect(out.map((s) => s.mode)).toEqual(["read", "listen", "watch", "read"]);
    expect(out[0].book.id).toBe(2); // the free one first
    expect(new Set(out.map((s) => s.book.id)).size).toBe(out.length);
    expect(out.some((s) => s.book.id === 5)).toBe(false); // nothing to try
  });
});
