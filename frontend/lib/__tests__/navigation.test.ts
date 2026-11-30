import { describe, expect, it } from "vitest";
import { safeNext } from "../navigation";

describe("safeNext", () => {
  it("allows same-origin paths", () => {
    expect(safeNext("/books/3")).toBe("/books/3");
    expect(safeNext("/checkout?type=book&id=3")).toBe("/checkout?type=book&id=3");
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "",
    null,
    undefined,
  ])("rejects %j", (raw) => {
    expect(safeNext(raw)).toBe("/library");
  });

  it("uses the given fallback", () => {
    expect(safeNext("//evil.example", "/")).toBe("/");
  });
});
