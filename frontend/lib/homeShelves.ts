// Small, pure helpers for assembling the home page's shelves. They live apart from
// the page so the rules (what counts as "free", when a shelf is just a repeat of
// another) can be unit-tested.
import type { ListBooksOpts } from "./api";
import { hasPreview } from "./previews";
import type { Book, Paginated } from "./types";

/** One shelf = one server query (FE-18): filtering the 20 newest books client-side
 *  hid older top-rated titles and most of the audio/video catalogue. Each shelf is
 *  its own cached hook, so shelves paint independently (and instantly on a revisit). */
// A shelf shows a handful of covers. Each asks for 16 rows (rather than the server
// default of 20) so the rows can be de-duplicated (distributeShelves) and still
// show ~10 distinct covers each.
const SHELF_SIZE = 16;
export const SHELF_QUERIES = {
  newArrivals: { ordering: "-created_at", page_size: SHELF_SIZE },
  topRated: { ordering: "-avg_rating", page_size: SHELF_SIZE },
  audiobooks: { ordering: "-created_at", has_audio: true, page_size: SHELF_SIZE },
  videos: { ordering: "-created_at", has_video: true, page_size: SHELF_SIZE },
  ebooks: { ordering: "-created_at", has_pdf: true, page_size: SHELF_SIZE },
} satisfies Record<string, ListBooksOpts>;

export type ShelfName = keyof typeof SHELF_QUERIES;
export type HomeShelves = Partial<Record<ShelfName, Paginated<Book>>>;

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

/** Fewest distinct books a home shelf needs before it is shown at all: a row of
 *  one to three covers leaves a big empty gap on desktop and reads as broken. */
export const MIN_SHELF_BOOKS = 4;

/** The shelf's books when there are enough of them to be worth a row, else []. */
export function fullShelf(books: Book[], min = MIN_SHELF_BOOKS): Book[] {
  return uniqueBooks(books).length >= min ? books : [];
}

/** Cheap-and-cheerful shelf: paid books at or under `max`, cheapest first. */
export function underPrice(books: Book[], max: number): Book[] {
  return books
    .filter((b) => !isFree(b) && Number(b.price) <= max)
    .sort((a, b) => Number(a.price) - Number(b.price));
}

/** A title that only exists as a video (no pages, no audio): it belongs on the video
 *  row, not among the books people read or listen to. */
export const isVideoOnly = (b: Pick<Book, "has_pdf" | "has_audio" | "has_video">): boolean =>
  b.has_video && !b.has_pdf && !b.has_audio;

export interface ShelfRow<K extends string = string> {
  key: K;
  books: Book[];
  /** Keep video-only titles off this row. */
  noVideoOnly?: boolean;
}

/**
 * Share the loaded books out between the home rows so the same covers don't fill
 * every row. Rows are served in `claimOrder` (narrow rows such as audio and video
 * first, so the broad "new arrivals" row can't take their only titles); each takes
 * books no earlier row has taken. A row left with fewer than `minSize` books is
 * topped back up from its own list (repeats are better than a near-empty row),
 * but never with a book already on `maxRows` rows, so no cover shows up on
 * every shelf. The original order of each row is kept, and each is capped at
 * `maxSize`.
 */
export function distributeShelves<K extends string>(
  rows: ShelfRow<K>[],
  claimOrder: K[],
  { minSize = 4, maxSize = 10, maxRows = 2 }: { minSize?: number; maxSize?: number; maxRows?: number } = {}
): Record<K, Book[]> {
  const shown = new Map<number, number>(); // book id -> rows it is on
  const out = {} as Record<K, Book[]>;
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const order = [...claimOrder, ...rows.map((r) => r.key).filter((k) => !claimOrder.includes(k))];
  for (const key of order) {
    const row = byKey.get(key);
    if (!row) continue;
    const pool = uniqueBooks(row.noVideoOnly ? row.books.filter((b) => !isVideoOnly(b)) : row.books);
    const fresh = new Set(pool.filter((b) => !shown.has(b.id)).map((b) => b.id));
    if (fresh.size < minSize) {
      // Top up with repeats, in the row's own order, until it reaches minSize.
      for (const b of pool) {
        if (fresh.size >= minSize) break;
        if ((shown.get(b.id) ?? 0) < maxRows) fresh.add(b.id);
      }
    }
    const books = pool.filter((b) => fresh.has(b.id)).slice(0, maxSize);
    books.forEach((b) => shown.set(b.id, (shown.get(b.id) ?? 0) + 1));
    out[key] = books;
  }
  return out;
}

// ---- "Start here" strip (first-time visitors) ------------------------------

export type StarterMode = "read" | "listen" | "watch";

export interface Starter {
  book: Book;
  mode: StarterMode;
}

/**
 * Up to `limit` titles a visitor can try right now, mixing formats: a clip to
 * watch, one to hear, then free samples to read. Free books go first within each.
 */
export function pickStarters(books: Book[], limit = 6): Starter[] {
  const seen = new Set<number>();
  const byFree = [...books].sort((a, b) => Number(Number(a.price) !== 0) - Number(Number(b.price) !== 0));
  const take = (mode: StarterMode, test: (b: Book) => boolean, max: number) => {
    const out: Starter[] = [];
    for (const b of byFree) {
      if (out.length >= max) break;
      if (seen.has(b.id) || b.is_owned || !test(b)) continue;
      seen.add(b.id);
      out.push({ book: b, mode });
    }
    return out;
  };
  const watch = take("watch", (b) => hasPreview(b, "video"), 1);
  const listen = take("listen", (b) => hasPreview(b, "audio"), 2);
  const read = take("read", (b) => Boolean(b.has_sample && b.has_pdf), limit);
  // Interleave so the row opens with variety rather than a block of one format.
  const mixed: Starter[] = [];
  const queues = [read, listen, watch];
  while (mixed.length < limit && queues.some((q) => q.length)) {
    for (const q of queues) {
      const next = q.shift();
      if (next && mixed.length < limit) mixed.push(next);
    }
  }
  return mixed;
}
