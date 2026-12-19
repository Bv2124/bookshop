import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Runs the real public/sw.js in a sandbox with a Map-backed Cache API, so the
// Range handling and the offline fallback are exercised end to end (the browser
// itself is not involved).

type Listener = (event: unknown) => void;

function boot(search = "") {
  const caches = new Map<string, Map<string, Response>>();
  const store = (name: string) => {
    if (!caches.has(name)) caches.set(name, new Map());
    return caches.get(name)!;
  };
  const keyOf = (r: Request | string) => {
    const u = new URL(typeof r === "string" ? r : r.url, "https://vaasi.test");
    return u.pathname;
  };
  const cacheApi = {
    open: async (name: string) => {
      const m = store(name);
      return {
        match: async (r: Request | string) => m.get(keyOf(r))?.clone(),
        put: async (r: Request | string, res: Response) => void m.set(keyOf(r), res),
        delete: async (r: Request | string) => m.delete(keyOf(r)),
        keys: async () => [...m.keys()].map((k) => new Request(`https://vaasi.test${k}`)),
      };
    },
    keys: async () => [...caches.keys()],
    delete: async (n: string) => caches.delete(n),
  };
  const listeners: Record<string, Listener> = {};
  // In a worker `self` IS the global scope, so lib/sw-lib.js's `self.VaasiSwLib`
  // becomes a global the script can read: model that with one sandbox object.
  const libSource = readFileSync(join(process.cwd(), "public/sw-lib.js"), "utf8");
  const sandbox: Record<string, unknown> = {
    location: new URL(`https://vaasi.test/sw.js${search}`),
    addEventListener: (t: string, l: Listener) => (listeners[t] = l),
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
    caches: cacheApi,
    Response,
    Request,
    URL,
    Promise,
    Blob,
    fetch: async () => {
      throw new TypeError("offline");
    },
    importScripts: () => vm.runInContext(libSource, ctx),
  };
  sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(readFileSync(join(process.cwd(), "public/sw.js"), "utf8"), ctx);

  const dispatch = (req: Request): Promise<Response> | undefined => {
    let answer: Promise<Response> | undefined;
    listeners.fetch({ request: req, respondWith: (p: Promise<Response>) => (answer = p) });
    return answer;
  };
  const lifecycle = async (type: "install" | "activate") => {
    const waits: Promise<unknown>[] = [];
    listeners[type]({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  return { caches, store, dispatch, lifecycle };
}

const FILE = new Uint8Array(Array.from({ length: 200 }, (_, i) => i));

async function withFile() {
  const sw = boot();
  sw.store("vaasi-offline-v1").set(
    "/offline-media/1/2/audio",
    new Response(FILE, { headers: { "Content-Type": "audio/mp4" } })
  );
  return sw;
}

describe("service worker: offline media", () => {
  it("serves the whole file with 200 and range headers", async () => {
    const sw = await withFile();
    const res = (await sw.dispatch(new Request("https://vaasi.test/offline-media/1/2/audio")))!;
    const r = await res;
    expect(r.status).toBe(200);
    expect(r.headers.get("Accept-Ranges")).toBe("bytes");
    expect(r.headers.get("Content-Type")).toBe("audio/mp4");
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(FILE);
  });

  it("answers a Range request with 206 and exactly those bytes", async () => {
    const sw = await withFile();
    const r = await sw.dispatch(
      new Request("https://vaasi.test/offline-media/1/2/audio", { headers: { Range: "bytes=10-19" } })
    )!;
    expect(r.status).toBe(206);
    expect(r.headers.get("Content-Range")).toBe("bytes 10-19/200");
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(FILE.slice(10, 20));
  });

  it("answers an open-ended range (what <audio> sends when seeking)", async () => {
    const sw = await withFile();
    const r = await sw.dispatch(
      new Request("https://vaasi.test/offline-media/1/2/audio", { headers: { Range: "bytes=190-" } })
    )!;
    expect(r.status).toBe(206);
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(FILE.slice(190));
  });

  it("answers 416 beyond the end and 404 for a file that isn't stored", async () => {
    const sw = await withFile();
    const bad = await sw.dispatch(
      new Request("https://vaasi.test/offline-media/1/2/audio", { headers: { Range: "bytes=900-" } })
    )!;
    expect(bad.status).toBe(416);
    const missing = await sw.dispatch(new Request("https://vaasi.test/offline-media/1/9/pdf"))!;
    expect(missing.status).toBe(404);
  });

  it("ignores /api/ requests entirely", async () => {
    const sw = await withFile();
    expect(sw.dispatch(new Request("https://vaasi.test/api/books/1/"))).toBeUndefined();
  });
});

describe("service worker: offline navigation", () => {
  it("shows the built-in offline page when a navigation fails", async () => {
    const sw = boot("?dev=1");
    await sw.lifecycle("install");
    const nav = new Request("https://vaasi.test/orders", { headers: { Accept: "text/html" } });
    Object.defineProperty(nav, "mode", { value: "navigate" });
    const r = await sw.dispatch(nav)!;
    expect(r.status).toBe(200);
    const html = await r.text();
    expect(html).toContain("You&rsquo;re offline");
    expect(html).toContain('href="/offline"');
  });

  it("activation removes old vaasi caches but keeps the downloads cache", async () => {
    const sw = boot();
    sw.store("vaasi-offline-v1");
    sw.store("vaasi-static-v0");
    sw.store("someone-elses");
    await sw.lifecycle("activate");
    expect([...sw.caches.keys()].sort()).toEqual(["someone-elses", "vaasi-offline-v1"]);
  });
});
