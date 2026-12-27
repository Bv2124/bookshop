// URL query <-> filter state for the store (/books) and the library (/library).
// The URL is the single source of truth, so a filtered list is shareable and the
// Back button restores it. Pure functions: no router, no window.

import type { LibraryOpts, ListBooksOpts } from "./api";
import type { Category } from "./types";

type Params = { get(name: string): string | null };

// ---- Store -----------------------------------------------------------------

export const STORE_ORDERINGS = [
  { value: "-avg_rating", label: "Top rated" },
  { value: "-published", label: "Newest" },
  { value: "title", label: "Title (A→Z)" },
  { value: "price", label: "Price (low→high)" },
  { value: "-price", label: "Price (high→low)" },
] as const;
/** Top rated first: the first slots (serial position) go to the best books, not to
 *  whichever titles happen to start with "A". */
export const DEFAULT_ORDERING = "-avg_rating";

export const FORMATS = ["pdf", "audio", "video"] as const;
export type FormatFilter = (typeof FORMATS)[number];
export const PRICES = ["free", "paid"] as const;
export type PriceFilter = (typeof PRICES)[number];

export interface StoreFilters {
  q: string;
  /** Category slug, "" = all. */
  category: string;
  /** Selected media, OR-ed ("audio or video"); [] = any. Canonical: sorted, unique. */
  format: FormatFilter[];
  price: PriceFilter | "";
  ordering: string;
  page: number;
}

export const EMPTY_STORE_FILTERS: StoreFilters = {
  q: "",
  category: "",
  format: [],
  price: "",
  ordering: DEFAULT_ORDERING,
  page: 1,
};

/** Positive integer from the query string, else 1. */
export function pageParam(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

/** Known formats from "audio,video" (or any list of them): unknown entries dropped,
 *  de-duplicated and sorted, so every spelling of a selection has one URL. */
export function normaliseFormats(raw: string | readonly string[] | null | undefined): FormatFilter[] {
  const parts = typeof raw === "string" ? raw.split(",") : (raw ?? []);
  const wanted = new Set(parts.map((p) => p.trim().toLowerCase()));
  return FORMATS.filter((f) => wanted.has(f)).sort();
}

/** The format selection with ``f`` switched on or off. */
export function toggleFormat(selected: readonly FormatFilter[], f: FormatFilter): FormatFilter[] {
  return normaliseFormats(selected.includes(f) ? selected.filter((x) => x !== f) : [...selected, f]);
}

export function parseStoreFilters(params: Params): StoreFilters {
  const ordering = params.get("ordering");
  const price = params.get("price");
  const category = (params.get("category") ?? "").trim();
  return {
    q: (params.get("q") ?? "").trim(),
    category: SLUG.test(category) ? category : "",
    format: normaliseFormats(params.get("format")),
    price: PRICES.find((p) => p === price) ?? "",
    ordering: STORE_ORDERINGS.some((o) => o.value === ordering) ? (ordering as string) : DEFAULT_ORDERING,
    page: pageParam(params.get("page")),
  };
}

/** The query string ("?a=b", or "" for all defaults) for a filter state. */
export function storeQuery(f: Partial<StoreFilters>): string {
  const qs = new URLSearchParams();
  if (f.q) qs.set("q", f.q);
  if (f.category) qs.set("category", f.category);
  const formats = normaliseFormats(f.format);
  if (formats.length) qs.set("format", formats.join(","));
  if (f.price) qs.set("price", f.price);
  if (f.ordering && f.ordering !== DEFAULT_ORDERING) qs.set("ordering", f.ordering);
  if (f.page && f.page > 1) qs.set("page", String(f.page));
  // A literal comma between formats ("format=audio,video"), not %2C; only that
  // value is touched, and it holds nothing but known format names.
  const s = qs.toString().replace(/(^|&)format=[^&]*/, (_m, lead: string) => `${lead}format=${formats.join(",")}`);
  return s ? `?${s}` : "";
}

/** The category shelves split for the two filter rows: the top-level categories, and the
 *  sub-categories of whichever top-level one the selected slug belongs to (the selection
 *  itself, or its parent). ``root`` is that top-level slug ("" when nothing is selected
 *  or the slug is unknown). Sub-categories whose parent is missing are shown top-level. */
export function categoryRows(
  categories: Category[],
  selected: string,
): { top: Category[]; root: string; subs: Category[] } {
  const slugs = new Set(categories.map((c) => c.slug));
  // Biggest shelves first (stable for ties), so the chips people most likely want
  // are the ones shown before "More".
  const top = categories
    .filter((c) => !c.parent || !slugs.has(c.parent))
    .sort((a, b) => b.book_count - a.book_count);
  const pick = categories.find((c) => c.slug === selected);
  const root = !pick ? "" : pick.parent && slugs.has(pick.parent) ? pick.parent : pick.slug;
  const subs = root
    ? categories.filter((c) => c.parent === root).sort((a, b) => b.book_count - a.book_count)
    : [];
  return { top, root, subs };
}

/** How many filters (not search/sort/page) are narrowing the list: one per removable
 *  pill, so each selected format counts. */
export function activeFilterCount(f: StoreFilters): number {
  return Number(Boolean(f.category)) + f.format.length + Number(Boolean(f.price));
}

/** True when anything at all (search included) narrows the list. */
export function hasAnyFilter(f: StoreFilters): boolean {
  return Boolean(f.q) || activeFilterCount(f) > 0;
}

export function storeApiOpts(f: StoreFilters): ListBooksOpts {
  return {
    page: f.page,
    search: f.q,
    ordering: f.ordering,
    category: f.category || undefined,
    format: f.format.length ? f.format.join(",") : undefined,
    price: f.price || undefined,
  };
}

// ---- Library ---------------------------------------------------------------

export const LIBRARY_ORDERINGS = [
  { value: "recent", label: "Recently opened" },
  { value: "added", label: "Recently added" },
  { value: "title", label: "Title (A→Z)" },
] as const;
/** Recently opened first: what the reader was in the middle of comes first. */
export const DEFAULT_LIBRARY_ORDERING = "recent";

export const LIBRARY_STATUSES = ["in_progress", "not_started", "finished"] as const;
/** Reading state; same definition as libraryStatus() in progressDetail.ts and the API. */
export type LibraryStatusFilter = (typeof LIBRARY_STATUSES)[number];

export interface LibraryFilters {
  q: string;
  kind: FormatFilter | "";
  /** Reading state, filtered on the server; "" = all. */
  status: LibraryStatusFilter | "";
  ordering: string;
  page: number;
}

export function parseLibraryFilters(params: Params): LibraryFilters {
  const ordering = params.get("ordering");
  const kind = params.get("kind");
  const status = params.get("status");
  return {
    q: (params.get("q") ?? "").trim(),
    kind: FORMATS.find((f) => f === kind) ?? "",
    status: LIBRARY_STATUSES.find((s) => s === status) ?? "",
    ordering: LIBRARY_ORDERINGS.some((o) => o.value === ordering)
      ? (ordering as string)
      : DEFAULT_LIBRARY_ORDERING,
    page: pageParam(params.get("page")),
  };
}

export function libraryQuery(f: Partial<LibraryFilters>): string {
  const qs = new URLSearchParams();
  if (f.q) qs.set("q", f.q);
  if (f.kind) qs.set("kind", f.kind);
  if (f.status) qs.set("status", f.status);
  if (f.ordering && f.ordering !== DEFAULT_LIBRARY_ORDERING) qs.set("ordering", f.ordering);
  if (f.page && f.page > 1) qs.set("page", String(f.page));
  const s = qs.toString();
  return s ? `?${s}` : "";
}

export function libraryApiOpts(f: LibraryFilters): LibraryOpts {
  return {
    page: f.page,
    q: f.q,
    kind: f.kind || undefined,
    status: f.status || undefined,
    ordering: f.ordering,
  };
}

/** Offline, filter the saved-books manifest on the device (no backend call). */
export function filterOfflineItems<
  T extends { title: string; kinds: { kind: string }[] },
>(items: T[], f: Pick<LibraryFilters, "q" | "kind" | "ordering">): T[] {
  const needle = f.q.toLowerCase();
  const out = items.filter(
    (i) =>
      (!needle || i.title.toLowerCase().includes(needle)) &&
      (!f.kind || i.kinds.some((k) => k.kind === f.kind))
  );
  if (f.ordering === "title") out.sort((a, b) => a.title.localeCompare(b.title));
  return out;
}
