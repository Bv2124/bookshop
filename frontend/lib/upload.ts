// File uploads with progress and cancel.
//
// fetch() can't report upload progress, so the admin and publisher forms send their
// multipart bodies through XMLHttpRequest instead. Everything else mirrors lib/api.ts
// (same /api base, Token header, ApiError contract and cache invalidation), so the
// rest of the app can't tell the difference.

import { ApiError, AUTH_EXPIRED_EVENT, clearToken, getToken } from "./api";
import type { Book, Collection, PublisherBook } from "./types";
import { bypassHttpCache, clearAll, invalidate } from "./cache";

const API_BASE = "/api";

export interface UploadProgress {
  /** Bytes sent so far. */
  loaded: number;
  /** Total bytes of the request body (0 when the browser can't tell). */
  total: number;
}

/** Thrown when the user pressed Cancel. Forms should treat it as "nothing happened". */
export class UploadCancelled extends Error {
  constructor() {
    super("Upload cancelled.");
    this.name = "UploadCancelled";
  }
}

export interface UploadOptions {
  onProgress?: (p: UploadProgress) => void;
  /** Abort the request (Cancel button). Rejects with UploadCancelled. */
  signal?: AbortSignal;
}

const NETWORK_ERROR = "Can't reach the server. Check your connection and try again.";

function parseError(status: number, text: string): ApiError {
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  const fieldErrors: Record<string, string[]> = {};
  let message = `Request failed (${status})`;
  if (status === 413) message = "That file is too large for the server. Try a smaller file.";
  if (body && typeof body === "object") {
    for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
      fieldErrors[key] = Array.isArray(value) ? value.map(String) : [String(value)];
    }
    if (fieldErrors.detail) message = fieldErrors.detail[0];
    else if (fieldErrors.non_field_errors) message = fieldErrors.non_field_errors[0];
  }
  return new ApiError(status, message, fieldErrors);
}

/** Send a multipart form with upload progress. Resolves with the parsed JSON body. */
export function sendForm<T>(
  method: "POST" | "PATCH",
  path: string,
  form: FormData,
  affects: string[],
  { onProgress, signal }: UploadOptions = {}
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new UploadCancelled());
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open(method, `${API_BASE}${path}`);
    xhr.setRequestHeader("Accept", "application/json");
    const token = getToken();
    if (token) xhr.setRequestHeader("Authorization", `Token ${token}`);

    const refresh = () => {
      bypassHttpCache();
      affects.forEach(invalidate);
    };
    const onAbort = () => xhr.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const done = () => signal?.removeEventListener("abort", onAbort);

    xhr.upload.onprogress = (e) => {
      onProgress?.({ loaded: e.loaded, total: e.lengthComputable ? e.total : 0 });
    };
    xhr.onload = () => {
      done();
      const status = xhr.status;
      const text = status === 204 ? "" : xhr.responseText;
      if (status === 401) {
        clearToken();
        clearAll();
        window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
      }
      if (status >= 200 && status < 300) {
        refresh();
        try {
          resolve((text ? JSON.parse(text) : undefined) as T);
        } catch {
          resolve(undefined as T);
        }
        return;
      }
      if (status >= 500) refresh(); // may have been applied before failing
      reject(parseError(status, text));
    };
    xhr.onerror = () => {
      done();
      refresh();
      reject(new ApiError(0, NETWORK_ERROR));
    };
    xhr.onabort = () => {
      done();
      reject(new UploadCancelled());
    };
    xhr.send(form);
  });
}

/** True when the form carries at least one non-empty file (worth showing progress for). */
export function hasFiles(form: FormData): boolean {
  for (const [, v] of form.entries()) {
    if (typeof v !== "string" && v.size > 0) return true;
  }
  return false;
}

// Same endpoints and cache prefixes as createBook/updateBook etc. in lib/api.ts.
const CATALOGUE = ["/books/", "/collections/", "/admin/stats/"];
const PUBLISHER_BOOKS = ["/publisher/", "/books/", "/publishers/"];

export const uploadBook = (form: FormData, id: number | undefined, opts?: UploadOptions) =>
  id === undefined
    ? sendForm<Book>("POST", "/books/", form, CATALOGUE, opts)
    : sendForm<Book>("PATCH", `/books/${id}/`, form, CATALOGUE, opts);

export const uploadMyBook = (form: FormData, id: number | undefined, opts?: UploadOptions) =>
  id === undefined
    ? sendForm<PublisherBook>("POST", "/publisher/books/", form, PUBLISHER_BOOKS, opts)
    : sendForm<PublisherBook>("PATCH", `/publisher/books/${id}/`, form, PUBLISHER_BOOKS, opts);

export const uploadCollection = (form: FormData, slug: string | undefined, opts?: UploadOptions) =>
  slug === undefined
    ? sendForm<Collection>("POST", "/collections/", form, ["/collections/"], opts)
    : sendForm<Collection>(
        "PATCH",
        `/collections/${encodeURIComponent(slug)}/`,
        form,
        ["/collections/"],
        opts
      );

// ---------------------------------------------------------------------------
// Forgiving input (Postel's law)
// ---------------------------------------------------------------------------

/** "₹1,299", "199/-", " 49.50 " → "1299", "199", "49.50". Returns "" for blank input
 *  and the trimmed text unchanged when it still isn't a number (the server explains). */
export function normalisePrice(raw: string): string {
  const t = raw
    .replace(/₹|rs\.?|inr/gi, "")
    .replace(/\/-\s*$/, "")
    .replace(/[,\s]/g, "")
    .trim();
  return t;
}

/** Durations as typed: "18720", "5:12:00", "48:00", "1h 5m". Returns seconds,
 *  null for blank, NaN for unreadable. */
export function parseDuration(raw: string): number | null {
  const t = raw.trim().toLowerCase();
  if (!t) return null;
  const hm = /^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?:in)?)?\s*(?:(\d+)\s*s)?$/.exec(t);
  if (hm && (hm[1] || hm[2] || hm[3])) {
    return Number(hm[1] ?? 0) * 3600 + Number(hm[2] ?? 0) * 60 + Number(hm[3] ?? 0);
  }
  if (!/^\d+(\.\d+)?$|^\d+:[0-5]?\d$|^\d+:[0-5]?\d:[0-5]?\d$/.test(t)) return NaN;
  return Math.round(t.split(":").reduce((total, part) => total * 60 + Number(part), 0));
}

/** Seconds → "h:mm:ss" / "m:ss" for the duration inputs ("" for none). */
export function formatDurationInput(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return "";
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** "example.com" → "https://example.com"; blank stays blank. */
export function normaliseUrl(raw: string): string {
  const t = raw.trim();
  if (!t) return "";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return t;
  return `https://${t.replace(/^\/+/, "")}`;
}

// ---------------------------------------------------------------------------
// Read facts from the chosen file (Tesler's law: the system does the typing)
// ---------------------------------------------------------------------------

/** Length in seconds of a local audio/video file, or null if the browser can't tell. */
export function mediaDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof document === "undefined") return resolve(null);
    const el = document.createElement(file.type.startsWith("video/") ? "video" : "audio");
    const url = URL.createObjectURL(file);
    const finish = (v: number | null) => {
      URL.revokeObjectURL(url);
      el.removeAttribute("src");
      resolve(v);
    };
    el.preload = "metadata";
    el.onloadedmetadata = () =>
      finish(Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration) : null);
    el.onerror = () => finish(null);
    setTimeout(() => finish(null), 10_000);
    el.src = url;
  });
}

/** Page count of a local PDF via pdf.js (already a dependency through react-pdf,
 *  loaded on demand so the forms don't pay for it up front). */
export async function pdfPageCount(file: File): Promise<number | null> {
  try {
    const { pdfjs } = await import("react-pdf");
    if (!pdfjs.GlobalWorkerOptions.workerSrc) {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url
      ).toString();
    }
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const n = doc.numPages;
    void doc.destroy();
    return n;
  } catch {
    return null;
  }
}
