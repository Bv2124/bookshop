import { describe, expect, it } from "vitest";
import { apiOrigin } from "../server/api";

describe("apiOrigin", () => {
  it("prefers API_INTERNAL_URL, then DJANGO_API_URL, then the public URL, then local Django", () => {
    expect(apiOrigin({ API_INTERNAL_URL: "http://api:8000/", DJANGO_API_URL: "http://x" })).toBe("http://api:8000");
    expect(apiOrigin({ DJANGO_API_URL: "https://d.example" })).toBe("https://d.example");
    expect(apiOrigin({ NEXT_PUBLIC_API_URL: "https://pub.example/api" })).toBe("https://pub.example");
    expect(apiOrigin({})).toBe("http://127.0.0.1:8000");
  });
});

import { publicMediaUrl } from "../server/api";

describe("publicMediaUrl", () => {
  it("swaps the internal API origin for the public media origin", () => {
    const env = { DJANGO_API_URL: "http://127.0.0.1:8000", NEXT_PUBLIC_MEDIA_ORIGIN: "https://cdn.example/" };
    expect(publicMediaUrl("http://127.0.0.1:8000/media/a.webp", env)).toBe("https://cdn.example/media/a.webp");
    expect(publicMediaUrl("https://other.example/a.webp", env)).toBe("https://other.example/a.webp");
    expect(publicMediaUrl("http://127.0.0.1:8000/media/a.webp", { DJANGO_API_URL: "http://127.0.0.1:8000" })).toBe(
      "http://127.0.0.1:8000/media/a.webp"
    );
    expect(publicMediaUrl(null, env)).toBeNull();
  });
});
