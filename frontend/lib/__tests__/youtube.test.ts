import { describe, expect, it } from "vitest";
import { youtubeEmbedUrl, youtubeId } from "../youtube";

const ID = "dQw4w9WgXcQ";

describe("youtubeId", () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?feature=share&v=${ID}`,
    `https://www.youtube.com/watch?list=PL123&index=2&v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube.com/live/${ID}`,
  ])("recognises %s", (url) => {
    expect(youtubeId(url)).toBe(ID);
  });

  it.each([
    "https://vimeo.com/123456",
    `https://example.com/watch?v=${ID}`,
    `https://www.youtube.com/watch?vv=${ID}`,
    "",
    null,
    undefined,
  ])("rejects %j", (url) => {
    expect(youtubeId(url)).toBeNull();
  });

  it("builds the embed URL", () => {
    expect(youtubeEmbedUrl(`https://youtu.be/${ID}`)).toBe(
      `https://www.youtube.com/embed/${ID}`
    );
  });
});
