import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, getBook } from "../api";
import { isServerWaking, markServerAnswered } from "../serverWake";
import { installWindow, memoryStorage, removeWindow } from "./helpers";

// A sleeping Render backend answers 502/503 from the proxy (or times out) for
// 30-60 s, then works. Reads must ride that out and flag "waking" meanwhile.

beforeEach(() => {
  installWindow(memoryStorage());
  vi.useFakeTimers();
  markServerAnswered();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  removeWindow();
});

const ok = () =>
  new Response(JSON.stringify({ id: 1, title: "Awake" }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
const gateway = () => new Response("bad gateway", { status: 502 });

describe("cold start", () => {
  it("keeps retrying 502s for a ~45 s cold start, flags waking, then succeeds", async () => {
    let calls = 0;
    const startedAt = Date.now();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls++;
        return Date.now() - startedAt < 45_000 ? gateway() : ok();
      })
    );
    const p = getBook(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(isServerWaking()).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(p).resolves.toMatchObject({ title: "Awake" });
    expect(calls).toBeGreaterThan(3);
    expect(isServerWaking()).toBe(false);
  });

  it("gives up after the wake budget and surfaces the 5xx", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => gateway()));
    const p = getBook(1).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(120_000);
    const err = await p;
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(502);
  });

  it("flags waking when a read is merely slow", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((resolve) => setTimeout(() => resolve(ok()), 8_000)))
    );
    const p = getBook(1);
    await vi.advanceTimersByTimeAsync(5_500);
    expect(isServerWaking()).toBe(true);
    await vi.advanceTimersByTimeAsync(3_000);
    await p;
    expect(isServerWaking()).toBe(false);
  });

  it("does not retry writes", async () => {
    const fetchMock = vi.fn(async () => gateway());
    vi.stubGlobal("fetch", fetchMock);
    const { addToWishlist } = await import("../api");
    const p = addToWishlist(1).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(10_000);
    await p;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
