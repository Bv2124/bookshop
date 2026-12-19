// Small, pure helpers for assembling the home page's shelves. They live apart from
// the page so the rules (what counts as "free", when a shelf is just a repeat of
// another) can be unit-tested.
import type { Book } from "./types";

/** A ₹0 book: anyone with an account can add it to their library at no cost. */
export const isFree = (b: Pick<Book, "price">): boolean => Number(b.price) === 0;

/** Merge lists into one, de-duplicated by id; the first list to mention a book wins. */
export function uniqueBooks(...lists: Book[][]): Book[] {
  const byId = new Map<number, Book>();
  for (const list of lists) for (const b of list) if (!byId.has(b.id)) byId.set(b.id, b);
  return [...byId.values()];
}

/** True when both lists hold exactly the same books (order ignored). */
export function isSameSet(a: Book[], b: Book[]): boolean {
  if (a.length !== b.length) return false;
  const ids = new Set(a.map((x) => x.id));
  return b.every((x) => ids.has(x.id));
}

/**
 * A shelf is worth showing only if it adds something: with a small catalogue
 * "every PDF" is often "every book", and the same row twice looks broken.
 */
export function worthShowing(shelf: Book[], ...alreadyShown: Book[][]): boolean {
  if (shelf.length === 0) return false;
  return !alreadyShown.some((s) => isSameSet(shelf, s));
}

/** Cheap-and-cheerful shelf: paid books at or under `max`, cheapest first. */
export function underPrice(books: Book[], max: number): Book[] {
  return books
    .filter((b) => !isFree(b) && Number(b.price) <= max)
    .sort((a, b) => Number(a.price) - Number(b.price));
}
