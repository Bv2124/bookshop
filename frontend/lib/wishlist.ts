// Optimistic wishlist updates across everything the cache holds (book detail,
// store lists, shelves, the wishlist page). Pure `withWishlistFlag` does the data
// rewrite so it can be unit tested; `applyWishlist` wires it to the cache.

import { optimistic } from "./cache";
import type { Book, Paginated } from "./types";

type Shaped = Partial<Paginated<Book>> & Partial<Book>;

function flipBook(b: Book, bookId: number, on: boolean): Book {
  const next = b.id === bookId && b.in_wishlist !== on ? { ...b, in_wishlist: on } : b;
  if (next.related_books?.some((r) => r.id === bookId && r.in_wishlist !== on)) {
    return { ...next, related_books: next.related_books.map((r) => flipBook(r, bookId, on)) };
  }
  return next;
}

/**
 * Rewrite one cached API payload for "book `bookId` is now (not) on the wishlist".
 * Handles a single book, a page of books, and (for /wishlist/ paths) removal.
 * Anything else comes back untouched (same reference).
 */
export function withWishlistFlag<T>(data: T, path: string, bookId: number, on: boolean): T {
  const d = data as Shaped;
  if (d && Array.isArray(d.results)) {
    if (path.startsWith("/wishlist/") && !on) {
      const kept = d.results.filter((b) => b.id !== bookId);
      if (kept.length === d.results.length) return data;
      return { ...d, results: kept, count: Math.max(0, (d.count ?? kept.length) - 1) } as T;
    }
    const results = d.results.map((b) => flipBook(b, bookId, on));
    return results.some((b, i) => b !== d.results![i]) ? ({ ...d, results } as T) : data;
  }
  if (d && typeof d.id === "number" && typeof d.title === "string") {
    const next = flipBook(d as Book, bookId, on);
    return next === d ? data : (next as T);
  }
  return data;
}

/** Update every cached view right now; call the returned function to roll back. */
export function applyWishlist(bookId: number, on: boolean): () => void {
  return optimistic<unknown>(
    (path) => path.startsWith("/books/") || path.startsWith("/wishlist/"),
    (data, path) => withWishlistFlag(data, path, bookId, on)
  );
}
