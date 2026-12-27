// Remembers the store list the shopper was looking at (search, filters, sort, page),
// so "← Back to store" on a book page returns to exactly that list instead of
// the plain first page. Per tab (sessionStorage), like the browser's own history.

const KEY = "vaasi:store-url";
const FALLBACK = "/books";

/** Record the current store URL ("/books" or "/books?…"). */
export function rememberStoreUrl(url: string): void {
  try {
    sessionStorage.setItem(KEY, url);
  } catch {
    /* private mode / storage full: the plain store link still works */
  }
}

/** The last store URL in this tab, or "/books". Only same-site store paths are trusted. */
export function lastStoreUrl(): string {
  try {
    const v = sessionStorage.getItem(KEY);
    return v && (v === FALLBACK || v.startsWith(`${FALLBACK}?`)) ? v : FALLBACK;
  } catch {
    return FALLBACK;
  }
}

const noopSubscribe = () => () => {};
export const storeUrlStore = {
  subscribe: noopSubscribe,
  getSnapshot: lastStoreUrl,
  getServerSnapshot: () => FALLBACK,
};
