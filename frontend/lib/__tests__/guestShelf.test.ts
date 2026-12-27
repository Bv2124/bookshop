import { afterEach, describe, expect, it, vi } from "vitest";
import {
  continueEntries,
  GUEST_SHELF_KEY,
  isBookmarked,
  parseShelf,
  readShelf,
  recordPreview,
  subscribeShelf,
  toggleBookmark,
  upsert,
  type GuestEntry,
} from "../guestShelf";
import { installWindow, memoryStorage, removeWindow } from "./helpers";

afterEach(removeWindow);

const b = (id: number) => ({ id, title: `Book ${id}`, cover_image: null, price: "1.00" });
const entry = (id: number, at: number): GuestEntry => ({ book: b(id), kind: "read", at });

describe("parseShelf", () => {
  it("treats missing or malformed data as empty", () => {
    expect(parseShelf(null)).toEqual({ bookmarks: [], history: [] });
    expect(parseShelf("{oops")).toEqual({ bookmarks: [], history: [] });
    expect(parseShelf(JSON.stringify({ bookmarks: [{ nope: 1 }], history: "x" }))).toEqual({
      bookmarks: [],
      history: [],
    });
  });
});

describe("upsert / continueEntries", () => {
  it("moves a repeat to the front and keeps one per book", () => {
    const list = upsert(upsert([entry(1, 1)], entry(2, 2)), entry(1, 3));
    expect(list.map((e) => e.book.id)).toEqual([1, 2]);
  });

  it("puts bookmarks before previews and de-duplicates across both", () => {
    const out = continueEntries({ bookmarks: [entry(3, 5)], history: [entry(1, 9), entry(3, 1)] });
    expect(out.map((e) => e.book.id)).toEqual([3, 1]);
  });
});

describe("toggleBookmark / recordPreview", () => {
  it("saves to localStorage, notifies listeners and toggles back off", () => {
    const store = memoryStorage();
    installWindow(store);
    const listener = vi.fn();
    const stop = subscribeShelf(listener);

    expect(toggleBookmark(b(7))).toBe(true);
    expect(isBookmarked(readShelf(), 7)).toBe(true);
    expect(store.getItem(GUEST_SHELF_KEY)).toContain('"id":7');
    expect(listener).toHaveBeenCalledTimes(1);

    expect(toggleBookmark(b(7))).toBe(false);
    expect(isBookmarked(readShelf(), 7)).toBe(false);

    recordPreview(b(8), "listen");
    expect(readShelf().history[0]).toMatchObject({ kind: "listen", book: { id: 8 } });
    stop();
  });

  it("returns the same object while nothing changed (stable for React)", () => {
    installWindow(memoryStorage());
    recordPreview(b(1), "read");
    expect(readShelf()).toBe(readShelf());
  });
});
