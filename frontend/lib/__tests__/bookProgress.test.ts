import { describe, expect, it } from "vitest";
import { clock, formatPercent, readingPace, timeLeftLabel } from "../bookProgress";
import type { Progress } from "../types";

const book = { page_count: 200, audio_duration: 3600, video_duration: 600 };
const progress = (p: Partial<Progress>): Progress => ({
  last_page: 1,
  audio_position: 0,
  video_position: 0,
  percent: 0,
  updated_at: "2026-01-01T00:00:00Z",
  ...p,
});

describe("formatPercent", () => {
  it("works each format out from its own position", () => {
    const p = progress({ last_page: 50, audio_position: 1800, video_position: 60, percent: 99 });
    expect(formatPercent("read", book, p)).toBe(25);
    expect(formatPercent("listen", book, p)).toBe(50);
    expect(formatPercent("watch", book, p)).toBe(10);
  });

  it("counts page 1 and no progress as not started", () => {
    expect(formatPercent("read", book, progress({ last_page: 1 }))).toBe(0);
    expect(formatPercent("read", book, null)).toBe(0);
    expect(formatPercent("listen", book, undefined)).toBe(0);
  });

  it("is null when the length is unknown", () => {
    const unknown = { page_count: null, audio_duration: null, video_duration: 0 };
    expect(formatPercent("read", unknown, progress({ last_page: 9 }))).toBeNull();
    expect(formatPercent("listen", unknown, progress({}))).toBeNull();
    expect(formatPercent("watch", unknown, progress({}))).toBeNull();
  });

  it("clamps to 0..100", () => {
    expect(formatPercent("listen", book, progress({ audio_position: 99999 }))).toBe(100);
    expect(formatPercent("read", book, progress({ last_page: 900 }))).toBe(100);
  });
});

describe("clock", () => {
  it.each([
    [0, "0:00"],
    [5.9, "0:05"],
    [65, "1:05"],
    [3725, "1:02:05"],
    [Number.NaN, "0:00"],
    [-3, "0:00"],
  ])("%s → %s", (s, out) => {
    expect(clock(s)).toBe(out);
  });
});

describe("timeLeftLabel", () => {
  it.each([
    [0, ""],
    [20, "Less than a minute left"],
    [25 * 60, "25 min left"],
    [3600, "1 h left"],
    [5400, "1 h 30 min left"],
  ])("%s → %j", (s, out) => {
    expect(timeLeftLabel(s)).toBe(out);
  });
});

describe("readingPace", () => {
  it("needs three usable gaps", () => {
    expect(readingPace([30, 40])).toBeNull();
    expect(readingPace([1, 2, 30, 900, 40])).toBeNull();
  });
  it("takes the median of usable gaps", () => {
    expect(readingPace([30, 40, 50])).toBe(40);
    expect(readingPace([30, 40, 50, 60, 1, 2000])).toBe(45);
  });
});
