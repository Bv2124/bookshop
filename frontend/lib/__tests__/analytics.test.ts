import { afterEach, describe, expect, it, vi } from "vitest";
import { buildEvent, track } from "../analytics";
import { createReporter } from "../monitor";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("buildEvent", () => {
  it("keeps scalar props and the path", () => {
    expect(buildEvent("view_book", { book: 5, free: true, from: "home" }, "/books/5")).toEqual({
      name: "view_book",
      props: { book: 5, free: true, from: "home" },
      path: "/books/5",
    });
  });
  it("omits props entirely when there are none", () => {
    expect(buildEvent("x")).toEqual({ name: "x" });
  });
  it("drops objects, NaN and anything that looks like personal data", () => {
    const e = buildEvent("signup", {
      email: "a@b.c",
      password: "x",
      token: "t",
      username: "bob",
      nested: { a: 1 },
      bad: NaN,
      ok: 1,
    });
    expect(e.props).toEqual({ ok: 1 });
  });
  it("truncates long strings and names", () => {
    const e = buildEvent("n".repeat(100), { message: "m".repeat(500) });
    expect(e.name).toHaveLength(64);
    expect((e.props!.message as string).length).toBe(200);
  });
});

describe("track", () => {
  it("is a silent no-op on the server", () => {
    expect(() => track("x")).not.toThrow();
  });

  function browser(onLine: boolean, sendBeacon?: () => boolean, fetchImpl?: () => Promise<unknown>) {
    vi.stubGlobal("window", { location: { pathname: "/books/3" } });
    vi.stubGlobal("navigator", { onLine, sendBeacon });
    if (fetchImpl) vi.stubGlobal("fetch", fetchImpl);
  }

  it("sends via sendBeacon with the current path", async () => {
    let sent: Blob | undefined;
    const beacon = vi.fn((_url: string, data: Blob) => {
      sent = data;
      return true;
    });
    browser(true, beacon as unknown as () => boolean);
    track("view_book", { book: 3 });
    expect(beacon).toHaveBeenCalledOnce();
    expect(beacon.mock.calls[0][0]).toBe("/api/events/");
    expect(JSON.parse(await sent!.text())).toEqual({ name: "view_book", props: { book: 3 }, path: "/books/3" });
  });

  it("sends the same random visitor id on every event", async () => {
    const data = new Map<string, string>();
    const sent: Blob[] = [];
    browser(true, ((_url: string, body: Blob) => sent.push(body) > 0) as unknown as () => boolean);
    vi.stubGlobal("window", {
      location: { pathname: "/" },
      localStorage: {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
      },
    });
    track("sample_open");
    track("sample_end");
    const ids = await Promise.all(sent.map(async (b) => JSON.parse(await b.text()).session));
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBe(ids[0]);
  });

  it("falls back to a keepalive fetch, and swallows its failure", () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error("down")));
    browser(true, () => false, fetchSpy as unknown as () => Promise<unknown>);
    expect(() => track("x")).not.toThrow();
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect((fetchSpy.mock.calls[0] as unknown[])[1]).toMatchObject({ method: "POST", keepalive: true });
  });

  it("drops events while offline", () => {
    const beacon = vi.fn(() => true);
    browser(false, beacon);
    track("x");
    expect(beacon).not.toHaveBeenCalled();
  });

  it("never throws even when the browser APIs do", () => {
    browser(true, () => {
      throw new Error("boom");
    });
    expect(() => track("x")).not.toThrow();
  });
});

describe("createReporter (monitor)", () => {
  it("dedupes identical messages", () => {
    const sent: string[] = [];
    const report = createReporter((m) => sent.push(m));
    expect(report("boom")).toBe(true);
    expect(report("boom")).toBe(false);
    expect(sent).toEqual(["boom"]);
  });
  it("stops after 5 distinct errors", () => {
    const sent: string[] = [];
    const report = createReporter((m) => sent.push(m));
    for (let i = 0; i < 9; i++) report(`error ${i}`);
    expect(sent).toHaveLength(5);
  });
  it("truncates long messages", () => {
    const sent: string[] = [];
    createReporter((m) => sent.push(m))("x".repeat(500));
    expect(sent[0]).toHaveLength(200);
  });
});
