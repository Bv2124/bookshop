import { describe, expect, it } from "vitest";
import { ssrHeaders } from "../server/api";

describe("ssrHeaders", () => {
  it("sends the server-render secret only when configured", () => {
    expect(ssrHeaders({})).toEqual({ Accept: "application/json" });
    expect(ssrHeaders({ API_SSR_SECRET: "k" })).toEqual({ Accept: "application/json", "X-SSR-Key": "k" });
  });
});
