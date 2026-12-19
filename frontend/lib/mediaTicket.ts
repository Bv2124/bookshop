// Short-lived reuse of media tickets, so the reader can start streaming without
// waiting for a ticket round trip when the user already hovered/focused the Read /
// Listen / Watch link (see prefetchMediaTicket).
//
// A ticket lives ~5 minutes server-side. We only hand one out again while it still
// has plenty of life left, and the cache key includes the account token, so one
// user's ticket can never be served to another (or after a logout/login).

import { getMediaTicket, getToken, isOffline } from "./api";
import type { MediaKind } from "./api";
import { isAvailableOffline } from "./offline";

/** A cached ticket is reused only for this long after it was issued. */
export const TICKET_REUSE_MS = 120_000;

interface Entry {
  ticket: string;
  expiresIn: number;
  at: number;
}

const cache = new Map<string, Entry>();
const pending = new Map<string, Promise<Entry>>();

const keyOf = (bookId: number, kind: MediaKind, token: string | null) =>
  `${token ?? ""}|${bookId}|${kind}`;

function fresh(entry: Entry | undefined, now: number): entry is Entry {
  return entry !== undefined && now - entry.at <= TICKET_REUSE_MS;
}

function fetchEntry(bookId: number, kind: MediaKind, key: string): Promise<Entry> {
  const running = pending.get(key);
  if (running) return running;
  const p = getMediaTicket(bookId, kind)
    .then(({ ticket, expires_in }) => {
      const entry = { ticket, expiresIn: expires_in || 300, at: Date.now() };
      cache.set(key, entry);
      return entry;
    })
    .finally(() => pending.delete(key));
  pending.set(key, p);
  return p;
}

/**
 * A ticket for this book and medium: a recent prefetched one when there is one
 * (with `expires_in` reduced by its age, so refresh timers stay correct),
 * otherwise a new one.
 */
export async function getTicketCached(
  bookId: number,
  kind: MediaKind
): Promise<{ ticket: string; expires_in: number }> {
  const key = keyOf(bookId, kind, getToken());
  const now = Date.now();
  let entry = cache.get(key);
  if (!fresh(entry, now)) {
    cache.delete(key);
    entry = await fetchEntry(bookId, kind, key);
  }
  const age = Math.floor((Date.now() - entry.at) / 1000);
  return { ticket: entry.ticket, expires_in: Math.max(30, entry.expiresIn - age) };
}

/** Fire-and-forget warm-up (hover / focus on a Read, Listen or Watch link). */
export function prefetchMediaTicket(bookId: number, kind: MediaKind): void {
  const token = getToken();
  // Nothing to warm when offline, or when a local copy will be played instead.
  if (!token || isOffline() || isAvailableOffline(bookId, kind)) return;
  const key = keyOf(bookId, kind, token);
  if (fresh(cache.get(key), Date.now()) || pending.has(key)) return;
  fetchEntry(bookId, kind, key).catch(() => {
    // Not an error: the reader will ask again when it opens.
  });
}

/** Forget every ticket (logout / user switch). */
export function clearMediaTickets(): void {
  cache.clear();
  pending.clear();
}

/** Props that prefetch a ticket when a link is hovered, focused or touched. */
export function ticketPrefetchProps(bookId: number, kind: MediaKind) {
  const warm = () => prefetchMediaTicket(bookId, kind);
  return { onMouseEnter: warm, onFocus: warm, onTouchStart: warm };
}
