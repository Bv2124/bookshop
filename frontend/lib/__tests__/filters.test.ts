import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  categoryRows,
  filterOfflineItems,
  libraryApiOpts,
  libraryQuery,
  normaliseFormats,
  parseLibraryFilters,
  parseStoreFilters,
  storeApiOpts,
  storeQuery,
  toggleFormat,
  EMPTY_STORE_FILTERS,
} from "../filters";

const qs = (s: string) => new URLSearchParams(s);

describe("store filters <-> URL", () => {
  it("parses valid values and ignores junk", () => {
    const f = parseStoreFilters(qs("q=%20dune%20&category=sci-fi&format=audio&price=free&ordering=-price&page=3"));
    expect(f).toEqual({ q: "dune", category: "sci-fi", format: ["audio"], price: "free", ordering: "-price", page: 3 });
    const bad = parseStoreFilters(qs("category=../x&format=epub&price=cheap&ordering=hax&page=-4"));
    expect(bad).toEqual(EMPTY_STORE_FILTERS);
  });

  it("defaults to top rated", () => {
    expect(parseStoreFilters(qs("")).ordering).toBe("-avg_rating");
    expect(storeQuery({ ordering: "-avg_rating" })).toBe("");
    expect(storeQuery({ ordering: "title" })).toBe("?ordering=title");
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
    expect(activeFilterCount({ ...EMPTY_STORE_FILTERS, category: "a", format: ["pdf"] })).toBe(2);
    // One per removable pill: each selected format counts.
    expect(activeFilterCount({ ...EMPTY_STORE_FILTERS, format: ["audio", "video"] })).toBe(2);
  });

  it("maps to API options without empty filters", () => {
    const o = storeApiOpts({ ...EMPTY_STORE_FILTERS, format: ["video"] });
    expect(o.format).toBe("video");
    expect(storeApiOpts({ ...EMPTY_STORE_FILTERS, format: ["audio", "video"] }).format).toBe("audio,video");
    expect(storeApiOpts(EMPTY_STORE_FILTERS).format).toBeUndefined();
    expect(o.category).toBeUndefined();
    expect(o.price).toBeUndefined();
  });
});

describe("multi-select format filter", () => {
  it("parses a comma list into a sorted, de-duplicated selection of known formats", () => {
    expect(parseStoreFilters(qs("format=video,audio")).format).toEqual(["audio", "video"]);
    expect(parseStoreFilters(qs("format=VIDEO,%20audio,audio,epub,")).format).toEqual(["audio", "video"]);
    expect(parseStoreFilters(qs("format=epub,mobi")).format).toEqual([]);
    expect(parseStoreFilters(qs("format=")).format).toEqual([]);
  });

  it("serialises canonically with a literal comma, and round-trips", () => {
    expect(storeQuery({ format: ["video", "audio", "video"] })).toBe("?format=audio,video");
    expect(storeQuery({ format: [] })).toBe("");
    const f = { ...EMPTY_STORE_FILTERS, q: "a,b", format: ["pdf", "video"] as const, price: "free" as const };
    const q = storeQuery({ ...f, format: [...f.format] });
    expect(q).toBe("?q=a%2Cb&format=pdf,video&price=free");
    expect(parseStoreFilters(qs(q.slice(1)))).toEqual({ ...f, format: ["pdf", "video"] });
  });

  it("keeps old single-format links working", () => {
    expect(parseStoreFilters(qs("format=audio")).format).toEqual(["audio"]);
    expect(storeQuery(parseStoreFilters(qs("format=audio")))).toBe("?format=audio");
  });

  it("toggles one format on and off", () => {
    expect(toggleFormat([], "video")).toEqual(["video"]);
    expect(toggleFormat(["video"], "audio")).toEqual(["audio", "video"]);
    expect(toggleFormat(["audio", "video"], "audio")).toEqual(["video"]);
    expect(normaliseFormats(["pdf", "pdf", "nope"])).toEqual(["pdf"]);
  });
});

describe("library filters", () => {
  it("defaults and round-trips", () => {
    expect(parseLibraryFilters(qs(""))).toEqual({ q: "", kind: "", status: "", ordering: "recent", page: 1 });
    const f = parseLibraryFilters(qs("q=a&kind=pdf&ordering=added&page=2"));
    expect(f).toEqual({ q: "a", kind: "pdf", status: "", ordering: "added", page: 2 });
    expect(libraryQuery(f)).toBe("?q=a&kind=pdf&ordering=added&page=2");
    expect(libraryQuery({ ordering: "recent" })).toBe("");
  });

  it("keeps the reading-state filter in the URL and sends it to the API", () => {
    const f = parseLibraryFilters(qs("status=finished&page=2"));
    expect(f.status).toBe("finished");
    expect(libraryQuery(f)).toBe("?status=finished&page=2");
    expect(libraryApiOpts(f).status).toBe("finished");
    expect(parseLibraryFilters(qs("status=done")).status).toBe("");
    expect(libraryApiOpts(parseLibraryFilters(qs(""))).status).toBeUndefined();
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

  it("puts the biggest categories first", () => {
    const small = cat("small", null, 1);
    const big = cat("big", null, 9);
    expect(categoryRows([small, big], "").top).toEqual([big, small]);
  });

  it("treats a sub-category whose parent is missing as top-level", () => {
    const orphan = cat("orph", "gone");
    expect(categoryRows([orphan], "orph")).toEqual({ top: [orphan], root: "orph", subs: [] });
  });
});
