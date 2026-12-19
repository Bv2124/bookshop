import { describe, expect, it } from "vitest";
import { isValidEmail } from "../validation";

describe("isValidEmail", () => {
  it("accepts ordinary addresses", () => {
    expect(isValidEmail("a@b.co")).toBe(true);
    expect(isValidEmail(" first.last+tag@mail.example.com ")).toBe(true);
  });
  it("rejects typos", () => {
    for (const bad of ["", "a", "a@b", "a@b.", "@b.com", "a b@c.com", "a@@b.com", "a@b.c"]) {
      expect(isValidEmail(bad), bad).toBe(false);
    }
  });
});
