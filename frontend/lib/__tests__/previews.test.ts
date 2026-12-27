import { describe, expect, it } from "vitest";
import { clock, hasPreview, previewLimit, previewSeconds } from "../previews";

// Must agree with store/previews.py (PreviewMathTests.test_preview_seconds).
describe("previewSeconds", () => {
  it("is 30 s, or a quarter of a short title, or nothing for a tiny one", () => {
    expect(previewSeconds(null)).toBe(30);
    expect(previewSeconds(600)).toBe(30);
    expect(previewSeconds(40)).toBe(10);
    expect(previewSeconds(8)).toBe(0);
  });

  it("uses the duration of the medium asked for", () => {
    const b = { audio_duration: 40, video_duration: 600 };
    expect(previewLimit(b, "audio")).toBe(10);
    expect(previewLimit(b, "video")).toBe(30);
  });
});

describe("hasPreview / clock", () => {
  it("reads preview_media", () => {
    expect(hasPreview({ preview_media: ["audio"] }, "audio")).toBe(true);
    expect(hasPreview({ preview_media: ["audio"] }, "video")).toBe(false);
    expect(hasPreview({}, "audio")).toBe(false);
  });

  it("formats m:ss", () => {
    expect(clock(7)).toBe("0:07");
    expect(clock(95.9)).toBe("1:35");
  });
});
