/* Pure helpers shared by the service worker (public/sw.js, via importScripts) and
 * the unit tests (lib/__tests__/swLib.test.ts, via require). No DOM, no network. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.VaasiSwLib = api;
})(typeof self !== "undefined" ? self : this, function () {
  var KINDS = { pdf: "application/pdf", audio: "audio/mpeg", video: "video/mp4" };

  /**
   * Parse an HTTP Range header against a resource of `size` bytes.
   * Returns null (no usable Range header: send everything), the string
   * "unsatisfiable" (416), or { start, end } with an inclusive end.
   * Multi-range requests are answered in full, which the RFC allows.
   */
  function parseRange(header, size) {
    if (!header || typeof header !== "string") return null;
    var m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(header);
    if (!m) return null; // malformed or multi-range: ignore, serve the whole file
    var a = m[1];
    var b = m[2];
    if (a === "" && b === "") return null;
    if (size <= 0) return "unsatisfiable";
    var start;
    var end;
    if (a === "") {
      // Suffix range: the last N bytes.
      var n = parseInt(b, 10);
      if (!(n > 0)) return "unsatisfiable";
      start = Math.max(0, size - n);
      end = size - 1;
    } else {
      start = parseInt(a, 10);
      end = b === "" ? size - 1 : Math.min(parseInt(b, 10), size - 1);
      if (start >= size) return "unsatisfiable";
      if (end < start) return null; // syntactically invalid (first > last): ignore
    }
    return { start: start, end: end };
  }

  /**
   * Status, byte window and headers for answering a request from a stored file.
   * `status` is 200 (full), 206 (partial) or 416.
   */
  function rangeResponseInfo(rangeHeader, size, contentType) {
    var base = {
      "Accept-Ranges": "bytes",
      "Content-Type": contentType,
      "Cache-Control": "no-store",
    };
    var r = parseRange(rangeHeader, size);
    if (r === "unsatisfiable") {
      base["Content-Range"] = "bytes */" + size;
      return { status: 416, start: 0, end: -1, headers: base };
    }
    if (r === null) {
      base["Content-Length"] = String(size);
      return { status: 200, start: 0, end: size - 1, headers: base };
    }
    base["Content-Length"] = String(r.end - r.start + 1);
    base["Content-Range"] = "bytes " + r.start + "-" + r.end + "/" + size;
    return { status: 206, start: r.start, end: r.end, headers: base };
  }

  /** Parse "/offline-media/{userId}/{bookId}/{kind}"; null when it is not one. */
  function parseOfflinePath(pathname) {
    var m = /^\/offline-media\/(\d+)\/(\d+)\/(pdf|audio|video)\/?$/.exec(pathname || "");
    if (!m) return null;
    return { userId: m[1], bookId: m[2], kind: m[3] };
  }

  /** Prefer the Content-Type saved with the file; otherwise guess by kind. */
  function contentTypeFor(kind, stored) {
    return stored || KINDS[kind] || "application/octet-stream";
  }

  /**
   * Routes whose HTML is the same static shell for everyone (auth is a token in
   * localStorage, never a cookie, so the server cannot render anything per-user).
   * Only these navigations are kept for offline use.
   */
  function isShellPage(pathname) {
    return (
      pathname === "/" ||
      pathname === "/offline" ||
      pathname === "/library" ||
      /^\/(read|listen|watch)\/\d+\/?$/.test(pathname || "")
    );
  }

  return {
    parseRange: parseRange,
    rangeResponseInfo: rangeResponseInfo,
    parseOfflinePath: parseOfflinePath,
    contentTypeFor: contentTypeFor,
    isShellPage: isShellPage,
  };
});
