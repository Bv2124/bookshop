import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The service worker's pure helpers are a plain script shared with public/sw.js.
const lib = createRequire(import.meta.url)("../../public/sw-lib.js") as {
  parseRange(header: string | null, size: number): null | "unsatisfiable" | { start: number; end: number };
  rangeResponseInfo(
    header: string | null,
    size: number,
    type: string
  ): { status: number; start: number; end: number; headers: Record<string, string> };
  parseOfflinePath(p: string): null | { userId: string; bookId: string; kind: string };
  contentTypeFor(kind: string, stored?: string | null): string;
  isShellPage(p: string): boolean;
};

describe("parseRange", () => {
  it("returns null without a usable header", () => {
    expect(lib.parseRange(null, 100)).toBeNull();
    expect(lib.parseRange("", 100)).toBeNull();
    expect(lib.parseRange("garbage", 100)).toBeNull();
    expect(lib.parseRange("bytes=0-1,5-9", 100)).toBeNull(); // multi-range: serve whole file
    expect(lib.parseRange("bytes=-", 100)).toBeNull();
    expect(lib.parseRange("bytes=9-3", 100)).toBeNull();
  });
  it("parses closed, open-ended and suffix ranges", () => {
    expect(lib.parseRange("bytes=0-9", 100)).toEqual({ start: 0, end: 9 });
    expect(lib.parseRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(lib.parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(lib.parseRange("bytes=-500", 100)).toEqual({ start: 0, end: 99 });
  });
  it("clamps an end past the file", () => {
    expect(lib.parseRange("bytes=50-999", 100)).toEqual({ start: 50, end: 99 });
  });
  it("flags ranges that start beyond the file", () => {
    expect(lib.parseRange("bytes=100-", 100)).toBe("unsatisfiable");
    expect(lib.parseRange("bytes=-0", 100)).toBe("unsatisfiable");
    expect(lib.parseRange("bytes=0-1", 0)).toBe("unsatisfiable");
  });
});

describe("rangeResponseInfo", () => {
  it("answers a full 200 when no range is asked for", () => {
    const r = lib.rangeResponseInfo(null, 1000, "application/pdf");
    expect(r.status).toBe(200);
    expect([r.start, r.end]).toEqual([0, 999]);
    expect(r.headers["Content-Length"]).toBe("1000");
    expect(r.headers["Accept-Ranges"]).toBe("bytes");
    expect(r.headers["Content-Type"]).toBe("application/pdf");
    expect(r.headers["Content-Range"]).toBeUndefined();
  });
  it("answers 206 with Content-Range for a range", () => {
    const r = lib.rangeResponseInfo("bytes=100-199", 1000, "audio/mpeg");
    expect(r.status).toBe(206);
    expect([r.start, r.end]).toEqual([100, 199]);
    expect(r.headers["Content-Range"]).toBe("bytes 100-199/1000");
    expect(r.headers["Content-Length"]).toBe("100");
  });
  it("answers 416 with the total size when unsatisfiable", () => {
    const r = lib.rangeResponseInfo("bytes=5000-", 1000, "video/mp4");
    expect(r.status).toBe(416);
    expect(r.headers["Content-Range"]).toBe("bytes */1000");
  });
});

describe("offline paths and pages", () => {
  it("parses only well-formed /offline-media/ paths", () => {
    expect(lib.parseOfflinePath("/offline-media/3/12/pdf")).toEqual({ userId: "3", bookId: "12", kind: "pdf" });
    expect(lib.parseOfflinePath("/offline-media/3/12/audio/")).toEqual({ userId: "3", bookId: "12", kind: "audio" });
    expect(lib.parseOfflinePath("/offline-media/3/12/exe")).toBeNull();
    expect(lib.parseOfflinePath("/offline-media/x/12/pdf")).toBeNull();
    expect(lib.parseOfflinePath("/api/books/1/")).toBeNull();
  });
  it("prefers the stored content type", () => {
    expect(lib.contentTypeFor("audio", "audio/ogg")).toBe("audio/ogg");
    expect(lib.contentTypeFor("pdf", null)).toBe("application/pdf");
    expect(lib.contentTypeFor("nope", null)).toBe("application/octet-stream");
  });
  it("keeps only static shell routes", () => {
    for (const p of ["/", "/offline", "/library", "/read/4", "/listen/4/", "/watch/40"]) {
      expect(lib.isShellPage(p)).toBe(true);
    }
    for (const p of ["/orders", "/account", "/books/4", "/read/abc", "/api/library/"]) {
      expect(lib.isShellPage(p)).toBe(false);
    }
  });
});
