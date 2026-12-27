import { afterEach, describe, expect, it } from "vitest";
import {
  archetypeFor,
  loadProfile,
  parseProfile,
  PROFILE_KEY,
  QUIZ_STEPS,
  recommend,
  saveProfile,
  scoreBook,
  shareText,
  timeFit,
  type Answers,
} from "../bookMatch";
import type { Book } from "../types";
import { installWindow, memoryStorage, removeWindow } from "./helpers";

afterEach(removeWindow);

const book = (id: number, over: Partial<Book> = {}): Book =>
  ({
    id,
    title: `Book ${id}`,
    price: "9.99",
    description: "",
    has_pdf: false,
    has_audio: false,
    has_video: false,
    audio_duration: null,
    video_duration: null,
    page_count: null,
    average_rating: null,
    is_owned: false,
    category: null,
    ...over,
  }) as Book;

const cat = (slug: string) => ({ id: 1, name: slug, slug });

const ANSWERS: Answers = { energy: "twist", sense: "listen", hook: "monsters", time: "deep" };

describe("quiz content", () => {
  it("has the four steps in order with their options", () => {
    expect(QUIZ_STEPS.map((s) => s.key)).toEqual(["energy", "sense", "hook", "time"]);
    expect(QUIZ_STEPS.map((s) => s.options.length)).toEqual([4, 3, 4, 3]);
  });

  it("gives every energy/sense combination its own archetype", () => {
    const titles = new Set<string>();
    for (const e of QUIZ_STEPS[0].options)
      for (const s of QUIZ_STEPS[1].options) titles.add(archetypeFor({ energy: e.key, sense: s.key }).title);
    expect(titles.size).toBe(12);
    expect(archetypeFor({ energy: "racing", sense: "read" }).title).toBe("The Midnight Strategist");
  });
});

describe("timeFit", () => {
  it("prefers short things for a sprint and long ones for a binge", () => {
    expect(timeFit(10, "sprint")).toBeGreaterThan(timeFit(300, "sprint"));
    expect(timeFit(300, "binge")).toBeGreaterThan(timeFit(10, "binge"));
    expect(timeFit(null, "deep")).toBe(1);
  });
});

describe("recommend", () => {
  const frankenstein = book(1, { title: "Frankenstein", has_pdf: true, has_audio: true, category: cat("classics") });
  const dracula = book(2, { title: "Dracula", has_pdf: true, has_audio: true, category: cat("classics") });
  const python = book(3, { title: "Think Python", has_pdf: true, category: cat("programming") });
  const film = book(4, { title: "Big Buck Bunny", has_video: true, category: cat("animation") });
  const all = [python, frankenstein, dracula, film];

  it("returns one distinct book per format, with the preferred format flagged", () => {
    const picks = recommend(all, ANSWERS);
    expect(picks.map((p) => p.format)).toEqual(["ebook", "audiobook", "video"]);
    expect(new Set(picks.map((p) => p.book.id)).size).toBe(3);
    const primary = picks.filter((p) => p.primary);
    expect(primary).toHaveLength(1);
    expect(primary[0].format).toBe("audiobook");
  });

  it("matches the rabbit hole by category before anything else", () => {
    const picks = recommend(all, ANSWERS);
    const audio = picks.find((p) => p.format === "audiobook")!;
    expect([1, 2]).toContain(audio.book.id);
    expect(audio.onTopic).toBe(true);
    // The ebook is the other monster classic, not the programming book.
    expect([1, 2]).toContain(picks.find((p) => p.format === "ebook")!.book.id);
    // Nothing on topic in video: still a pick, flagged as a wildcard.
    const video = picks.find((p) => p.format === "video")!;
    expect(video.book.id).toBe(4);
    expect(video.onTopic).toBe(false);
  });

  it("skips formats nothing comes in, owned books, and is deterministic", () => {
    const owned = { ...frankenstein, is_owned: true };
    const picks = recommend([owned, python], ANSWERS);
    expect(picks.map((p) => p.book.id)).toEqual([3]);
    expect(recommend(all, ANSWERS)).toEqual(recommend([...all].reverse(), ANSWERS));
  });

  it("favours titles with a playable preview", () => {
    const plain = book(10, { has_audio: true, category: cat("classics") });
    const clip = book(11, { has_audio: true, category: cat("classics"), preview_media: ["audio"] });
    expect(scoreBook(clip, ANSWERS, "audiobook")).toBeGreaterThan(scoreBook(plain, ANSWERS, "audiobook"));
  });
});

describe("shareText", () => {
  it("names the archetype, the top pick and the link", () => {
    const arch = archetypeFor(ANSWERS);
    const picks = recommend([book(1, { title: "Dracula", has_audio: true, category: cat("classics") })], ANSWERS);
    const text = shareText(arch, picks, "https://example.test/#book-match");
    expect(text).toContain(arch.title);
    expect(text).toContain("Dracula");
    expect(text).toContain("https://example.test/#book-match");
  });
});

describe("Brain Profile persistence", () => {
  it("round-trips through localStorage", () => {
    installWindow(memoryStorage());
    expect(loadProfile()).toBeNull();
    saveProfile(ANSWERS);
    expect(loadProfile()?.answers).toEqual(ANSWERS);
  });

  it("rejects malformed or out-of-date data", () => {
    expect(parseProfile("not json")).toBeNull();
    expect(parseProfile(JSON.stringify({ answers: { ...ANSWERS, hook: "dragons" }, at: 1 }))).toBeNull();
    expect(parseProfile(JSON.stringify({ answers: ANSWERS }))).toBeNull();
    expect(PROFILE_KEY).toMatch(/_v1$/);
  });
});
