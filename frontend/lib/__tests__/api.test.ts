import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  AUTH_EXPIRED_EVENT,
  getBook,
  getToken,
  isNotFound,
  listBooks,
  saveProgressKeepalive,
  setToken,
} from "../api";
import { installWindow, memoryStorage, removeWindow } from "./helpers";

let win: EventTarget;

beforeEach(() => {
  win = installWindow(memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
  removeWindow();
});

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function fetchReturning(status: number, body: unknown) {
  return vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse(status, body));
}

describe("request()", () => {
  it("on 401 clears the token and dispatches vaasi:auth-expired", async () => {
    setToken("abc");
    vi.stubGlobal("fetch", fetchReturning(401, { detail: "Invalid token." }));
    const onExpired = vi.fn();
    win.addEventListener("vaasi:auth-expired", onExpired);

    await expect(getBook(1)).rejects.toMatchObject({ status: 401, message: "Invalid token." });
    expect(AUTH_EXPIRED_EVENT).toBe("vaasi:auth-expired");
    expect(getToken()).toBeNull();
    expect(onExpired).toHaveBeenCalledOnce();
  });

  it("sends the stored token", async () => {
    setToken("abc");
    const fetchMock = fetchReturning(200, { id: 1 });
    vi.stubGlobal("fetch", fetchMock);
    await getBook(1);
    const init = fetchMock.mock.calls[0][1]!;
    expect((init.headers as Record<string, string>).Authorization).toBe("Token abc");
  });

  it("maps a network failure to the friendly message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      })
    );
    const err = await getBook(1).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(0);
    expect((err as ApiError).message).toMatch(
      /^Can't reach the server\. Check your connection and try again\./
    );
  });

  it("exposes DRF field errors on a 400", async () => {
    vi.stubGlobal(
      "fetch",
      fetchReturning(400, {
        price: ["Ensure this value is greater than or equal to 0."],
        title: "Required.",
      })
    );
    const err = await getBook(1).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(400);
    expect((err as ApiError).fieldErrors).toEqual({
      price: ["Ensure this value is greater than or equal to 0."],
      title: ["Required."],
    });
  });

  it("isNotFound recognises a 404 ApiError only", async () => {
    vi.stubGlobal("fetch", fetchReturning(404, { detail: "No Book matches the given query." }));
    const err = await getBook(99).catch((e: unknown) => e);
    expect(isNotFound(err)).toBe(true);
    expect(isNotFound(new ApiError(500, "x"))).toBe(false);
    expect(isNotFound(new Error("x"))).toBe(false);
  });
});

describe("listBooks", () => {
  it("sends media filters as 1 and omits unset ones", async () => {
    const fetchMock = fetchReturning(200, { count: 0, next: null, previous: null, results: [] });
    vi.stubGlobal("fetch", fetchMock);
    await listBooks({ ordering: "-avg_rating", has_audio: true, has_pdf: false });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/books/?ordering=-avg_rating&has_audio=1");
  });
});

describe("saveProgressKeepalive", () => {
  it("PUTs with keepalive and the token, and never throws", async () => {
    setToken("abc");
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit): Promise<Response> => {
      throw new TypeError("offline");
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(() => saveProgressKeepalive(7, { percent: 50 })).not.toThrow();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/books/7/progress/");
    expect(init?.method).toBe("PUT");
    expect(init?.keepalive).toBe(true);
    expect((init?.headers as Record<string, string>).Authorization).toBe("Token abc");
    // Let the rejected promise settle; the internal .catch must swallow it.
    await new Promise((r) => setTimeout(r, 0));
  });
});
