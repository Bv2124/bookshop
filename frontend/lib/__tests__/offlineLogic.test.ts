import { describe, expect, it } from "vitest";
import {
  MAX_OFFLINE_BYTES,
  MAX_UNVERIFIED_MS,
  accessState,
  checkSizeCap,
  compactOutbox,
  diffEntitlements,
  downloadKey,
  formatBytes,
  offlineMediaPath,
  totalBytes,
} from "../offlineLogic";
import type { DownloadRecord, ManifestItem, OutboxItem } from "../offlineLogic";

const rec = (bookId: number, kind: DownloadRecord["kind"], version = "v1", size = 10): DownloadRecord => ({
  userId: 1,
  bookId,
  kind,
  version,
  size,
  downloadedAt: 0,
  lastVerifiedAt: 0,
});
const item = (id: number, kinds: Array<[DownloadRecord["kind"], string]>): ManifestItem => ({
  book_id: id,
  title: `Book ${id}`,
  kinds: kinds.map(([kind, version]) => ({ kind, version, size: 10, path: "" })),
  external_video: false,
});

describe("keys", () => {
  it("builds the synthetic media URL and record key", () => {
    expect(offlineMediaPath(7, 42, "audio")).toBe("/offline-media/7/42/audio");
    expect(downloadKey(7, 42, "audio")).toBe("7:42:audio");
  });
});

describe("diffEntitlements", () => {
  const downloads = [rec(1, "pdf"), rec(2, "pdf", "old"), rec(3, "audio"), rec(4, "video")];
  const manifest = [
    item(1, [["pdf", "v1"]]),
    item(2, [["pdf", "new"]]),
    // book 3 refunded: absent. book 4 still owned but the video file was removed:
    item(4, [["pdf", "x"]]),
  ];
  const diff = diffEntitlements(downloads, manifest);
  it("removes refunded books and files that no longer exist", () => {
    expect(diff.remove.map((d) => d.bookId).sort()).toEqual([3, 4]);
  });
  it("marks a changed version stale instead of deleting it", () => {
    expect(diff.stale.map((d) => d.bookId)).toEqual([2]);
  });
  it("keeps current files", () => {
    expect(diff.keep.map((d) => d.bookId)).toEqual([1]);
  });
  it("does nothing for an empty device", () => {
    expect(diffEntitlements([], manifest)).toEqual({ remove: [], stale: [], keep: [] });
  });
});

describe("accessState", () => {
  const now = 100 * 24 * 3600 * 1000;
  it("always allows a copy while online", () => {
    expect(accessState({ lastVerifiedAt: 0 }, now, true)).toBe("ok");
  });
  it("allows an offline copy verified within 14 days", () => {
    expect(accessState({ lastVerifiedAt: now - MAX_UNVERIFIED_MS }, now, false)).toBe("ok");
    expect(accessState({ lastVerifiedAt: now - 1000 }, now, false)).toBe("ok");
  });
  it("asks to reconnect after 14 days offline", () => {
    expect(accessState({ lastVerifiedAt: now - MAX_UNVERIFIED_MS - 1 }, now, false)).toBe("reconnect");
  });
});

describe("size cap", () => {
  it("accepts up to exactly the cap", () => {
    expect(checkSizeCap(MAX_OFFLINE_BYTES - 100, 100).ok).toBe(true);
  });
  it("refuses beyond the cap with a plain-language message", () => {
    const r = checkSizeCap(MAX_OFFLINE_BYTES - 100, 101);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/500 MB/);
  });
  it("sums sizes", () => {
    expect(totalBytes([{ size: 5 }, { size: 7 }])).toBe(12);
  });
  it("formats bytes", () => {
    expect(formatBytes(0)).toBe("0 MB");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(formatBytes(300 * 1024 * 1024)).toBe("300 MB");
    expect(formatBytes(3 * 1024 ** 3)).toBe("3.0 GB");
  });
});

describe("compactOutbox", () => {
  const mk = (seq: number, over: Partial<OutboxItem>): OutboxItem => ({
    seq,
    userId: 1,
    kind: "progress",
    key: "progress:1",
    method: "PUT",
    path: "/books/1/progress/",
    body: {},
    ts: seq * 1000,
    ...over,
  });

  it("replays in seq order", () => {
    const out = compactOutbox([
      mk(3, { kind: "bookmark-create", key: "b3", method: "POST", path: "/bookmarks/" }),
      mk(1, { kind: "bookmark-create", key: "b1", method: "POST", path: "/bookmarks/" }),
      mk(2, { kind: "annotation-create", key: "a2", method: "POST", path: "/annotations/" }),
    ]);
    expect(out.map((i) => i.seq)).toEqual([1, 2, 3]);
  });

  it("collapses progress per book to the latest write, merging fields", () => {
    const out = compactOutbox([
      mk(1, { body: { last_page: 2, percent: 10 }, ts: 1000 }),
      mk(2, { body: { last_page: 9, percent: 45 }, ts: 3000 }),
      mk(3, { body: { last_page: 5, percent: 25 }, ts: 2000 }), // older by timestamp, later in the queue
      mk(4, { key: "progress:2", path: "/books/2/progress/", body: { audio_position: 30 } }),
    ]);
    expect(out).toHaveLength(2);
    const book1 = out.find((i) => i.key === "progress:1")!;
    expect(book1.body).toEqual({ last_page: 9, percent: 45 }); // newest timestamp wins
    expect(book1.seq).toBe(2);
    expect(out.find((i) => i.key === "progress:2")!.body).toEqual({ audio_position: 30 });
  });

  it("keeps fields only an earlier progress write had", () => {
    const out = compactOutbox([
      mk(1, { body: { audio_position: 30, percent: 5 }, ts: 1 }),
      mk(2, { body: { last_page: 3 }, ts: 2 }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].body).toEqual({ audio_position: 30, percent: 5, last_page: 3 });
  });

  it("cancels a create that was deleted again while offline", () => {
    const out = compactOutbox([
      mk(1, { kind: "bookmark-create", key: "bm", method: "POST", path: "/bookmarks/", ref: "tmp-1" }),
      mk(2, { kind: "bookmark-delete", key: "bm-del", method: "DELETE", path: "/bookmarks/tmp/", cancelsRef: "tmp-1", body: null }),
      mk(3, { kind: "bookmark-create", key: "bm2", method: "POST", path: "/bookmarks/", ref: "tmp-2" }),
    ]);
    expect(out.map((i) => i.seq)).toEqual([3]);
  });

  it("sends a repeated delete once", () => {
    const del = { kind: "bookmark-delete" as const, key: "bookmark:9", method: "DELETE" as const, path: "/bookmarks/9/", body: null };
    expect(compactOutbox([mk(1, del), mk(2, del)]).map((i) => i.seq)).toEqual([1]);
  });
});
