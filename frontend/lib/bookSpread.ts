// Two-page "book" layout for the PDF reader, laid out like a printed book: the
// first page stands alone on the right (a cover) and every other page faces its
// neighbour: an even page on the left, the odd page after it on the right. The
// last page pairs up like any other; it is alone only when it falls on the left
// (an even page count), with nothing to face it.

export type Slot = "left" | "right";

/** The pages shown together with ``page`` (one or two, in order). */
export function spreadOf(page: number, total: number): number[] {
  if (total <= 1) return [1];
  const p = Math.min(Math.max(1, Math.round(page)), total);
  if (p === 1) return [1];
  const left = p % 2 === 0 ? p : p - 1;
  return left + 1 <= total ? [left, left + 1] : [left];
}

/** First page of the spread holding ``page``: the spread's identity. */
export function spreadStart(page: number, total: number): number {
  return spreadOf(page, total)[0];
}

/** Which side of the book a page sits on. */
export function pageSlot(page: number, total: number): Slot {
  if (page === 1 || total <= 1) return "right";
  return page % 2 === 0 ? "left" : "right";
}

/** Start of the next spread, or null at the back of the book. */
export function nextSpreadStart(page: number, total: number): number | null {
  const s = spreadOf(page, total);
  const end = s[s.length - 1];
  return end < total ? end + 1 : null;
}

/** Start of the previous spread, or null at the cover. */
export function prevSpreadStart(page: number, total: number): number | null {
  const start = spreadStart(page, total);
  return start > 1 ? spreadStart(start - 1, total) : null;
}
