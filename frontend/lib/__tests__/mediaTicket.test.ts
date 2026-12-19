import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ token: "tok-A" as string | null, n: 0 }));
vi.mock("../api", () => ({
  getToken: () => state.token,
  isOffline: () => false,
  getMediaTicket: vi.fn(async () => ({ ticket: `t${++state.n}`, expires_in: 300 })),
}));
vi.mock("../offline", () => ({ isAvailableOffline: () => false }));

import { getMediaTicket } from "../api";
import { TICKET_REUSE_MS, clearMediaTickets, getTicketCached, prefetchMediaTicket } from "../mediaTicket";

beforeEach(() => {
  vi.useFakeTimers();
  state.token = "tok-A";
  state.n = 0;
  vi.mocked(getMediaTicket).mockClear();
  clearMediaTickets();
});
afterEach(() => vi.useRealTimers());

describe("media ticket cache", () => {
  it("reuses a prefetched ticket inside the reuse window, shrinking expires_in", async () => {
    prefetchMediaTicket(1, "pdf");
    await vi.advanceTimersByTimeAsync(0);
    vi.advanceTimersByTime(60_000);
    const t = await getTicketCached(1, "pdf");
    expect(t.ticket).toBe("t1");
    expect(t.expires_in).toBeLessThanOrEqual(240);
    expect(getMediaTicket).toHaveBeenCalledTimes(1);
  });

  it("asks again once the cached ticket is too old", async () => {
    await getTicketCached(1, "pdf");
    vi.advanceTimersByTime(TICKET_REUSE_MS + 1000);
    expect((await getTicketCached(1, "pdf")).ticket).toBe("t2");
  });

  it("never shares a ticket across users or media", async () => {
    await getTicketCached(1, "pdf");
    state.token = "tok-B";
    expect((await getTicketCached(1, "pdf")).ticket).toBe("t2");
    expect((await getTicketCached(1, "audio")).ticket).toBe("t3");
  });

  it("does not prefetch without a signed-in user", () => {
    state.token = null;
    prefetchMediaTicket(1, "pdf");
    expect(getMediaTicket).not.toHaveBeenCalled();
  });
});
