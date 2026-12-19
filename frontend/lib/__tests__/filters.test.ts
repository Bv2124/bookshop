import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  categoryRows,
  filterOfflineItems,
  libraryQuery,
  parseLibraryFilters,
  parseStoreFilters,
  storeApiOpts,
  storeQuery,
  EMPTY_STORE_FILTERS,
} from "../filters";

const qs = (s: string) => new URLSearchParams(s);

describe("store filters <-> URL", () => {
  it("parses valid values and ignores junk", () => {
    const f = parseStoreFilters(qs("q=%20dune%20&category=sci-fi&format=audio&price=free&ordering=-price&page=3"));
    expect(f).toEqual({ q: "dune", category: "sci-fi", format: "audio", price: "free", ordering: "-price", page: 3 });
    const bad = parseStoreFilters(qs("category=../x&format=epub&price=cheap&ordering=hax&page=-4"));
    expect(bad).toEqual(EMPTY_STORE_FILTERS);
  });

  it("omits defaults when serialising and round-trips", () => {
    expect(storeQuery(EMPTY_STORE_FILTERS)).toBe("");
    const f = { ...EMPTY_STORE_FILTERS, category: "education", price: "paid" as const, page: 2, ordering: "price" };
    const q = storeQuery(f);
    expect(q).toBe("?category=education&price=paid&ordering=price&page=2");
    expect(parseStoreFilters(qs(q.slice(1)))).toEqual(f);
  });

  it("counts only narrowing filters", () => {
    expect(activeFilterCount({ ...EMPTY_STORE_FILTERS, q: "x", ordering: "price" })).toBe(0);
    expect(activeFilterCount({ ...EMPTY_STORE_FILTERS, category: "a", format: "pdf" })).toBe(2);
  });

  it("maps to API options without empty filters", () => {
    const o = storeApiOpts({ ...EMPTY_STORE_FILTERS, format: "video" });
    expect(o.format).toBe("video");
    expect(o.category).toBeUndefined();
    expect(o.price).toBeUndefined();
  });
});

describe("library filters", () => {
  it("defaults and round-trips", () => {
    expect(parseLibraryFilters(qs(""))).toEqual({ q: "", kind: "", ordering: "added", page: 1 });
    const f = parseLibraryFilters(qs("q=a&kind=pdf&ordering=recent&page=2"));
    expect(f).toEqual({ q: "a", kind: "pdf", ordering: "recent", page: 2 });
    expect(libraryQuery(f)).toBe("?q=a&kind=pdf&ordering=recent&page=2");
    expect(libraryQuery({ ordering: "added" })).toBe("");
  });

  it("filters the offline manifest locally", () => {
    const items = [
      { title: "Zebra", kinds: [{ kind: "pdf" }] },
      { title: "Apple", kinds: [{ kind: "audio" }, { kind: "pdf" }] },
    ];
    expect(filterOfflineItems(items, { q: "", kind: "audio", ordering: "added" }).map((i) => i.title)).toEqual(["Apple"]);
    expect(filterOfflineItems(items, { q: "zeb", kind: "", ordering: "added" })).toHaveLength(1);
    expect(filterOfflineItems(items, { q: "", kind: "", ordering: "title" }).map((i) => i.title)).toEqual(["Apple", "Zebra"]);
  });
});


describe("categoryRows", () => {
  const cat = (slug: string, parent: string | null = null, n = 1) => ({
    id: slug.length, name: slug, slug, parent, book_count: n,
  });
  const all = [cat("edu", null, 3), cat("sci", "edu", 2), cat("tech", "edu", 1), cat("thr", null, 1)];

  it("shows only top-level categories and no sub-row when nothing is selected", () => {
    expect(categoryRows(all, "")).toEqual({ top: [all[0], all[3]], root: "", subs: [] });
  });

  it("opens the sub-row for a selected parent or for one of its children", () => {
    expect(categoryRows(all, "edu")).toMatchObject({ root: "edu", subs: [all[1], all[2]] });
    expect(categoryRows(all, "sci")).toMatchObject({ root: "edu", subs: [all[1], all[2]] });
  });

  it("has no sub-row for a category without children, or an unknown slug", () => {
    expect(categoryRows(all, "thr")).toMatchObject({ root: "thr", subs: [] });
    expect(categoryRows(all, "nope")).toMatchObject({ root: "", subs: [] });
  });

  it("treats a sub-category whose parent is missing as top-level", () => {
    const orphan = cat("orph", "gone");
    expect(categoryRows([orphan], "orph")).toEqual({ top: [orphan], root: "orph", subs: [] });
  });
});
