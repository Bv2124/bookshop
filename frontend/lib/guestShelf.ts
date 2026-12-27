// What a signed-out visitor has saved or sampled, kept in this browser only.
//
// Two lists: bookmarks (titles they explicitly saved) and history (titles they
// previewed: a sample opened, a clip played). The home page uses them to show a
// "Continue" row to returning guests instead of the first-visit strip. Only the few
// fields a card needs are stored, never anything about the visitor.

import { safeStorage } from "./storage";
import type { Book } from "./types";

export type GuestBook = Pick<Book, "id" | "title"> &
  Partial<Pick<Book, "author_name" | "cover_image" | "cover_thumb" | "price">>;

export type GuestKind = "read" | "listen" | "watch" | "bookmark";

export interface GuestEntry {
  book: GuestBook;
  /** How they met it last. */
  kind: GuestKind;
  /** Epoch ms. */
  at: number;
}

export interface GuestShelf {
  bookmarks: GuestEntry[];
  history: GuestEntry[];
}

export const GUEST_SHELF_KEY = "vaasi_guest_shelf_v1";
const CHANGE_EVENT = "vaasi:guest-shelf";
const MAX_ENTRIES = 12;

const EMPTY: GuestShelf = { bookmarks: [], history: [] };

function slim(b: GuestBook): GuestBook {
  return {
    id: b.id,
    title: b.title,
    author_name: b.author_name,
    cover_image: b.cover_image ?? null,
    cover_thumb: b.cover_thumb ?? null,
    price: b.price,
  };
}

function isEntry(x: unknown): x is GuestEntry {
  const e = x as GuestEntry;
  return !!e && typeof e.at === "number" && !!e.book && typeof e.book.id === "number" && typeof e.book.title === "string";
}

/** Parse what storage holds; anything malformed reads as empty. */
export function parseShelf(raw: string | null): GuestShelf {
  if (!raw) return EMPTY;
  try {
    const v = JSON.parse(raw) as Partial<GuestShelf>;
    return {
      bookmarks: Array.isArray(v.bookmarks) ? v.bookmarks.filter(isEntry) : [],
      history: Array.isArray(v.history) ? v.history.filter(isEntry) : [],
    };
  } catch {
    return EMPTY;
  }
}

/** `list` with `entry` moved to the front (one entry per book), capped. */
export function upsert(list: GuestEntry[], entry: GuestEntry): GuestEntry[] {
  return [entry, ...list.filter((e) => e.book.id !== entry.book.id)].slice(0, MAX_ENTRIES);
}

/** Bookmarks first, then previews, one card per book, newest first in each. */
export function continueEntries(shelf: GuestShelf, limit = 6): GuestEntry[] {
  const seen = new Set<number>();
  const out: GuestEntry[] = [];
  for (const e of [...shelf.bookmarks, ...shelf.history]) {
    if (seen.has(e.book.id)) continue;
    seen.add(e.book.id);
    out.push(e);
  }
  return out.slice(0, limit);
}

// ---- storage + change notifications ----------------------------------------

let cachedRaw: string | null | undefined;
let cachedShelf: GuestShelf = EMPTY;

/** The current shelf (a stable object until it changes, for useSyncExternalStore). */
export function readShelf(): GuestShelf {
  const raw = safeStorage.get(GUEST_SHELF_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedShelf = parseShelf(raw);
  }
  return cachedShelf;
}

function write(next: GuestShelf): void {
  safeStorage.set(GUEST_SHELF_KEY, JSON.stringify(next));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function subscribeShelf(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === GUEST_SHELF_KEY) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export const serverShelf = (): GuestShelf => EMPTY;

export function isBookmarked(shelf: GuestShelf, bookId: number): boolean {
  return shelf.bookmarks.some((e) => e.book.id === bookId);
}

/** Add or remove a guest bookmark; returns the new state (true = saved). */
export function toggleBookmark(book: GuestBook): boolean {
  const shelf = readShelf();
  const on = !isBookmarked(shelf, book.id);
  write({
    ...shelf,
    bookmarks: on
      ? upsert(shelf.bookmarks, { book: slim(book), kind: "bookmark", at: Date.now() })
      : shelf.bookmarks.filter((e) => e.book.id !== book.id),
  });
  return on;
}

/** Remember that the visitor sampled `book` (sample opened, clip played). */
export function recordPreview(book: GuestBook, kind: Exclude<GuestKind, "bookmark">): void {
  const shelf = readShelf();
  write({ ...shelf, history: upsert(shelf.history, { book: slim(book), kind, at: Date.now() }) });
}
