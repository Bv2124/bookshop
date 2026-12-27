import { describe, expect, it } from "vitest";
import { hasProgress, isInProgress, resumeMedium, streakLabel } from "../resume";
import type { LibraryEntry } from "../types";

const prog = (o: Partial<NonNullable<LibraryEntry["progress"]>> = {}) => ({
  last_page: 1,
  audio_position: 0,
  video_position: 0,
  percent: 0,
  updated_at: "",
  ...o,
});
const book = (o = {}) => ({ has_pdf: true, has_audio: true, has_video: false, ...o }) as LibraryEntry["book"];

describe("resume helpers", () => {
  it("only counts progress past the defaults", () => {
    expect(hasProgress("read", prog())).toBe(false);
    expect(hasProgress("read", prog({ last_page: 5 }))).toBe(true);
    expect(hasProgress("listen", prog({ audio_position: 30 }))).toBe(true);
    expect(hasProgress("watch", null)).toBe(false);
  });

  it("resumes the medium with progress, else the first", () => {
    expect(resumeMedium({ book: book(), progress: prog({ audio_position: 9 }) })).toBe("listen");
    expect(resumeMedium({ book: book(), progress: null })).toBe("read");
    expect(resumeMedium({ book: book({ has_pdf: false, has_audio: false }), progress: null })).toBeNull();
  });

  it("prefers the format used last", () => {
    const p = prog({ last_page: 40, audio_position: 9, last_medium: "listen" });
    expect(resumeMedium({ book: book(), progress: p })).toBe("listen");
    expect(resumeMedium({ book: book(), progress: prog({ last_page: 40, last_medium: "read" }) })).toBe("read");
    // A format the book no longer has is ignored.
    expect(resumeMedium({ book: book({ has_audio: false }), progress: p })).toBe("read");
  });

  it("decides what is 'in progress'", () => {
    expect(isInProgress({ progress: null, last_opened_at: null })).toBe(false);
    expect(isInProgress({ progress: null, last_opened_at: "2026-01-01T00:00:00Z" })).toBe(true);
    expect(isInProgress({ progress: prog({ percent: 12 }), last_opened_at: null })).toBe(true);
  });

  it("words the streak", () => {
    expect(streakLabel(0)).toBe("");
    expect(streakLabel(4)).toBe("4-day streak");
  });
});
