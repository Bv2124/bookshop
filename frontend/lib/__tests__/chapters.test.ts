import { describe, expect, it } from "vitest";
import {
  chapterEnd,
  chapterIndexAt,
  chaptersIn,
  formatClock,
  pageAtTime,
  parseClock,
  syncAnchors,
  timeAtPage,
} from "../chapters";
import type { BookChapter } from "../types";

const ch = (id: number, page: number | null, audio: number | null, video: number | null = null): BookChapter => ({
  id,
  title: `Chapter ${id}`,
  position: id,
  page,
  audio_start: audio,
  video_start: video,
});

const chapters = [ch(2, 20, 600), ch(1, 1, 0), ch(3, 50, null, 10)];

describe("chaptersIn", () => {
  it("keeps only chapters in that format, ordered by start", () => {
    expect(chaptersIn(chapters, "audio_start").map((c) => c.id)).toEqual([1, 2]);
    expect(chaptersIn(chapters, "page").map((c) => [c.id, c.start, c.index])).toEqual([
      [1, 1, 0],
      [2, 20, 1],
      [3, 50, 2],
    ]);
    expect(chaptersIn(chapters, "video_start").map((c) => c.id)).toEqual([3]);
    expect(chaptersIn(undefined, "page")).toEqual([]);
  });
});

describe("chapterIndexAt / chapterEnd", () => {
  const pages = chaptersIn(chapters, "page");
  it("finds the containing chapter", () => {
    expect(chapterIndexAt(pages, 1)).toBe(0);
    expect(chapterIndexAt(pages, 19)).toBe(0);
    expect(chapterIndexAt(pages, 20)).toBe(1);
    expect(chapterIndexAt(pages, 400)).toBe(2);
    expect(chapterIndexAt(chaptersIn(chapters, "video_start"), 5)).toBe(-1);
  });
  it("gives where a chapter ends", () => {
    expect(chapterEnd(pages, 0, 111)).toBe(20);
    expect(chapterEnd(pages, 2, 111)).toBe(111);
  });
});

describe("read-along mapping", () => {
  const anchors = syncAnchors(chapters, 1200, 100);
  it("builds increasing anchors from chapters with both positions", () => {
    expect(anchors).toEqual([
      [0, 1],
      [600, 20],
      [1200, 100],
    ]);
  });
  it("drops anchors that would go backwards", () => {
    expect(syncAnchors([ch(1, 30, 100), ch(2, 10, 200)], 300, 40)).toEqual([
      [0, 1],
      [100, 30],
      [300, 40],
    ]);
  });
  it("maps time to page and back", () => {
    expect(pageAtTime(0, anchors)).toBe(1);
    expect(pageAtTime(300, anchors)).toBe(10);
    expect(pageAtTime(600, anchors)).toBe(20);
    expect(pageAtTime(900, anchors)).toBe(60);
    expect(pageAtTime(5000, anchors)).toBe(100);
    expect(timeAtPage(20, anchors)).toBe(600);
    expect(timeAtPage(60, anchors)).toBe(900);
    expect(timeAtPage(100, anchors)).toBe(1200);
    expect(timeAtPage(1, anchors)).toBe(0);
  });
  it("falls back to a straight line with no chapters", () => {
    const line = syncAnchors([], 100, 11);
    expect(pageAtTime(50, line)).toBe(6);
    expect(timeAtPage(6, line)).toBe(50);
  });
});

describe("chapter times in the editor", () => {
  it("reads seconds, m:ss and h:mm:ss", () => {
    expect(parseClock("")).toBeNull();
    expect(parseClock("  ")).toBeNull();
    expect(parseClock("75")).toBe(75);
    expect(parseClock("1:15")).toBe(75);
    expect(parseClock("1:01:15")).toBe(3675);
    expect(parseClock("2:30.5")).toBe(150.5);
  });
  it("flags what it can't read", () => {
    expect(parseClock("abc")).toBeNaN();
    expect(parseClock("1:75")).toBeNaN();
    expect(parseClock("-5")).toBeNaN();
  });
  it("writes times back the same way", () => {
    expect(formatClock(null)).toBe("");
    expect(formatClock(75)).toBe("1:15");
    expect(formatClock(3675)).toBe("1:01:15");
    expect(parseClock(formatClock(3675))).toBe(3675);
  });
});
