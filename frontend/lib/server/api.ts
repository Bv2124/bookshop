// Server-side (RSC / route handler) access to the Django API for PUBLIC data, used
// for SEO: metadata, JSON-LD, the sitemap and first-paint HTML. The browser never
// imports this; it talks to /api through the Next proxy (see lib/api.ts).

import { SITE_URL } from "../site";

/** Where the Django API lives, for server-to-server calls. Same precedence as the
 *  /api rewrite in next.config.mjs (DJANGO_API_URL), with API_INTERNAL_URL first so a
 *  private network address can be used in production. */
export function apiOrigin(env: Record<string, string | undefined> = process.env): string {
  const raw =
    env.API_INTERNAL_URL || env.DJANGO_API_URL || env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
  return raw.replace(/\/+$/, "").replace(/\/api$/, "");
}

/** Absolute media URLs built by Django carry the origin it saw (often an internal
 *  address). When a public media origin is configured, point crawlers there instead. */
export function publicMediaUrl(
  url: string | null | undefined,
  env: Record<string, string | undefined> = process.env
): string | null {
  if (!url) return null;
  const media = (env.NEXT_PUBLIC_MEDIA_ORIGIN ?? "").replace(/\/+$/, "");
  const internal = apiOrigin(env);
  if (media && url.startsWith(`${internal}/`)) return `${media}${url.slice(internal.length)}`;
  return url;
}

/** Headers for server-to-server calls. API_SSR_SECRET (server-only, never sent to
 *  the browser) must equal DJANGO_SSR_SECRET on the backend: it tells Django this
 *  is the frontend rendering a page for some visitor, so it is rate-limited as the
 *  site renderer rather than as one very busy anonymous IP. */
export function ssrHeaders(env: Record<string, string | undefined> = process.env): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (env.API_SSR_SECRET) headers["X-SSR-Key"] = env.API_SSR_SECRET;
  return headers;
}

export type ServerResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number }; // 0 = API unreachable / timed out

const TIMEOUT_MS = 4000;

/**
 * GET a public API path (e.g. "/books/3/") with ISR-style caching. Never throws:
 * callers decide what a 404 vs an unreachable API means (notFound() vs degrade).
 */
export async function serverGet<T>(path: string, revalidate = 60): Promise<ServerResult<T>> {
  const url = `${apiOrigin()}/api${path.startsWith("/") ? path : `/${path}`}`;
  try {
    const res = await fetch(url, {
      headers: ssrHeaders(),
      next: { revalidate },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, status: 0 };
  }
}

export { SITE_URL };
