/* Vaasi service worker (plain JS, no build step).
 *
 * What it does:
 *   1. Serves locally stored copies of purchased books from the Cache API under
 *      synthetic URLs  /offline-media/{userId}/{bookId}/{kind}  with correct HTTP
 *      Range support, so <audio>, <video> and pdf.js behave exactly as online.
 *   2. If a page navigation fails because the device is offline, shows a small
 *      built-in "You're offline" page that links to /offline.
 *   3. In production only: keeps hashed /_next/static files and the static HTML
 *      shell of a few reader routes so those routes can open offline.
 *
 * What it never does: touch /api/* or any request that carries credentials, cache
 * API responses, or see an auth token. The page downloads files itself (see
 * lib/offline.ts) and only hands the finished bytes to the cache.
 */
/* global VaasiSwLib */
importScripts("/sw-lib.js");

var OFFLINE_CACHE = "vaasi-offline-v1"; // user downloads: owned by lib/offline.ts, never purged here
var SHELL_CACHE = "vaasi-shell-v1"; // offline page
var STATIC_CACHE = "vaasi-static-v1"; // hashed build assets (production only)
var PAGES_CACHE = "vaasi-pages-v1"; // static HTML shells (production only)
var KEEP = [OFFLINE_CACHE, SHELL_CACHE, STATIC_CACHE, PAGES_CACHE];
var MAX_PAGES = 40;
var IS_DEV = /[?&]dev=1/.test(self.location.search);

var SHELL_URL = "/offline-shell";
var SHELL_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1">' +
  "<title>Offline - Vaasi</title>" +
  "<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;" +
  "font-family:system-ui,sans-serif;background:#f7f7f8;color:#18181b;text-align:center;padding:24px}" +
  "@media(prefers-color-scheme:dark){body{background:#0a0a0c;color:#e7e7ea}a{color:#a78bfa}}" +
  "main{max-width:26rem}h1{font-size:1.4rem;margin:0 0 .5rem}p{margin:.5rem 0;line-height:1.5;opacity:.8}" +
  "a{color:#6d28d9;font-weight:600}</style></head><body><main>" +
  "<h1>You&rsquo;re offline</h1>" +
  "<p>This page needs an internet connection. Books you saved for offline use still open.</p>" +
  '<p><a href="/offline">Open my offline library</a></p>' +
  '<p><a href="javascript:location.reload()">Try again</a></p>' +
  "</main></body></html>";

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then(function (cache) {
        return cache.put(
          SHELL_URL,
          new Response(SHELL_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } })
        );
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (names) {
        return Promise.all(
          names
            .filter(function (n) {
              // Only our own namespace; drop old versions of it.
              return n.indexOf("vaasi-") === 0 && KEEP.indexOf(n) === -1;
            })
            .map(function (n) {
              return caches.delete(n);
            })
        );
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET" && req.method !== "HEAD") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.indexOf("/offline-media/") === 0) {
    event.respondWith(serveOffline(req, url));
    return;
  }
  if (url.pathname.indexOf("/api/") === 0) return; // never touched

  if (req.mode === "navigate") {
    event.respondWith(handleNavigation(req, url));
    return;
  }
  if (IS_DEV) return;

  if (url.pathname.indexOf("/_next/static/") === 0) {
    event.respondWith(cacheFirst(req, STATIC_CACHE));
    return;
  }
  // Warm-up fetches from lib/offline.ts ask for the HTML of a reader route.
  if (VaasiSwLib.isShellPage(url.pathname) && acceptsHtml(req)) {
    event.respondWith(networkFirstPage(req, url));
  }
});

function acceptsHtml(req) {
  return (req.headers.get("accept") || "").indexOf("text/html") !== -1;
}

// ---- Offline media ---------------------------------------------------------

function serveOffline(req, url) {
  var parsed = VaasiSwLib.parseOfflinePath(url.pathname);
  if (!parsed) return Promise.resolve(new Response("Not found", { status: 404 }));
  return caches
    .open(OFFLINE_CACHE)
    .then(function (cache) {
      return cache.match(url.pathname);
    })
    .then(function (stored) {
      if (!stored) return new Response("Not found", { status: 404 });
      return stored.blob().then(function (blob) {
        var type = VaasiSwLib.contentTypeFor(parsed.kind, stored.headers.get("Content-Type"));
        var info = VaasiSwLib.rangeResponseInfo(req.headers.get("Range"), blob.size, type);
        var body =
          req.method === "HEAD" || info.status === 416
            ? null
            : info.status === 206
              ? blob.slice(info.start, info.end + 1, type)
              : blob;
        return new Response(body, { status: info.status, headers: info.headers });
      });
    })
    .catch(function () {
      return new Response("Not found", { status: 404 });
    });
}

// ---- Navigation fallback ---------------------------------------------------

function handleNavigation(req, url) {
  var cacheable = !IS_DEV && VaasiSwLib.isShellPage(url.pathname);
  return fetch(req)
    .then(function (res) {
      if (cacheable && res.ok && res.type === "basic") {
        var copy = res.clone();
        caches.open(PAGES_CACHE).then(function (c) {
          return c.put(url.pathname, copy).then(function () {
            return trim(c, MAX_PAGES);
          });
        });
      }
      return res;
    })
    .catch(function () {
      return caches
        .open(PAGES_CACHE)
        .then(function (c) {
          return cacheable ? c.match(url.pathname) : undefined;
        })
        .then(function (hit) {
          return hit || caches.open(SHELL_CACHE).then(function (c) { return c.match(SHELL_URL); });
        })
        .then(function (res) {
          return res || new Response("You're offline.", { status: 503 });
        });
    });
}

function networkFirstPage(req, url) {
  return fetch(req)
    .then(function (res) {
      if (res.ok && res.type === "basic") {
        var copy = res.clone();
        caches.open(PAGES_CACHE).then(function (c) {
          return c.put(url.pathname, copy);
        });
      }
      return res;
    })
    .catch(function () {
      return caches.open(PAGES_CACHE).then(function (c) {
        return c.match(url.pathname).then(function (hit) {
          return hit || Response.error();
        });
      });
    });
}

function cacheFirst(req, name) {
  return caches.open(name).then(function (cache) {
    return cache.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res.ok && res.type === "basic") {
          cache.put(req, res.clone()).then(function () { return trim(cache, 500); });
        }
        return res;
      });
    });
  });
}

function trim(cache, max) {
  return cache.keys().then(function (keys) {
    var extra = keys.length - max;
    if (extra <= 0) return undefined;
    return Promise.all(keys.slice(0, extra).map(function (k) { return cache.delete(k); }));
  });
}
