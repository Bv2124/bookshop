// Time spent with a book, reported to the server for the daily goal. The players
// add seconds here as they go (only while something is genuinely happening:
// audio playing, a page being read); the next progress save for that book picks
// them up (see saveProgress in api.ts), so no extra requests are made.

/** The server refuses more than this per save; anything over waits for the next. */
export const MAX_SECONDS_PER_SAVE = 900;

const pending = new Map<number, number>();
// Every second added since the page loaded (saved or not): only ever grows.
let addedSinceLoad = 0;

export function addActiveSeconds(bookId: number, seconds: number): void {
  if (!Number.isFinite(seconds) || seconds <= 0) return;
  pending.set(bookId, (pending.get(bookId) ?? 0) + seconds);
  addedSinceLoad += seconds;
}

/** Total seconds added since the page loaded, for "today so far" counters that
 *  add to a server total fetched earlier. */
export function activeSecondsAdded(): number {
  return addedSinceLoad;
}

/** Whole seconds waiting for ``bookId`` (up to the per-save cap), removed from the pool. */
export function takeActiveSeconds(bookId: number): number {
  const total = pending.get(bookId) ?? 0;
  const take = Math.min(MAX_SECONDS_PER_SAVE, Math.floor(total));
  const rest = total - take;
  if (rest > 0) pending.set(bookId, rest);
  else pending.delete(bookId);
  return take;
}

/** Seconds waiting, without taking them (for "today so far" displays). */
export function peekActiveSeconds(bookId?: number): number {
  if (bookId !== undefined) return pending.get(bookId) ?? 0;
  let sum = 0;
  pending.forEach((v) => (sum += v));
  return sum;
}
