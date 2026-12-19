import { describe, expect, it } from "vitest";
import { scoreMessage, TASTER_TOPICS } from "../studyQuiz";

describe("taster quiz data", () => {
  it("has unique topic keys and three questions per topic", () => {
    const keys = TASTER_TOPICS.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const t of TASTER_TOPICS) expect(t.questions).toHaveLength(3);
  });

  it("every question has 2+ distinct choices and a valid answer index", () => {
    for (const t of TASTER_TOPICS) {
      for (const q of t.questions) {
        expect(q.choices.length).toBeGreaterThanOrEqual(2);
        expect(new Set(q.choices).size).toBe(q.choices.length);
        expect(Number.isInteger(q.answer)).toBe(true);
        expect(q.answer).toBeGreaterThanOrEqual(0);
        expect(q.answer).toBeLessThan(q.choices.length);
        expect(q.explanation.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("scoreMessage", () => {
  it("scales with the score", () => {
    expect(scoreMessage(3, 3)).toMatch(/Perfect/);
    expect(scoreMessage(2, 3)).toMatch(/Nice work/);
    expect(scoreMessage(0, 3)).toMatch(/Good start/);
  });

  it("is empty for an empty quiz", () => {
    expect(scoreMessage(0, 0)).toBe("");
  });
});
