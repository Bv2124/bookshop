import { securityHeaders } from "./lib/securityHeaders.mjs";

/** @type {import('next').NextConfig} */

// Where the Django REST API lives. Override with DJANGO_API_URL in the
// environment if your backend runs somewhere other than the dev default.
const DJANGO_API_URL = process.env.DJANGO_API_URL || "http://127.0.0.1:8000";

// Origins the browser may talk to directly besides this site (see the CSP in
// lib/securityHeaders.mjs): the public API URL, a dedicated media/CDN origin, and
// the Django host itself (absolute cover URLs built by Django point there).
const BACKEND_ORIGINS = [
  process.env.NEXT_PUBLIC_API_URL,
  process.env.NEXT_PUBLIC_MEDIA_ORIGIN,
  DJANGO_API_URL,
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Images are plain <img> tags (components/BookCover.tsx), so the optimiser
  // endpoint is unused attack surface.
  images: { unoptimized: true },
  // The /api rewrite below also carries audio and video. Next drops a proxied
  // request after 30s by default, and a paused or well-buffered player stops
  // reading for longer than that, which surfaces as "media error 3".
  experimental: { proxyTimeout: 60 * 60 * 1000 },
  // Django's DRF router serves URLs WITH a trailing slash (e.g. /api/books/).
  // Don't let Next 308-redirect the slash away before the rewrite runs.
  skipTrailingSlashRedirect: true,
  // Proxy every /api/* request to Django so the browser only ever talks to
  // the Next.js origin. This sidesteps CORS entirely in development.
  // Note: :path* drops the trailing slash, so we append one in the
  // destination — every DRF endpoint we call ends in a slash, and Django's
  // APPEND_SLASH would otherwise 301-redirect (looping the proxy).
  // Static files in /public (logo, GIFs, icons) are re-checked daily and may be
  // served stale for a week while the browser revalidates in the background.
  async headers() {
    return [
      // Security headers on every route (CSP + HSTS are production-only).
      {
        source: "/:path*",
        headers: securityHeaders({
          production: process.env.NODE_ENV === "production",
          extraOrigins: BACKEND_ORIGINS,
        }),
      },
      // The service worker script must always be revalidated so a new version is
      // picked up on the next visit, and may control the whole origin.
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/:path((?!_next/|api/).*).(gif|png|webp|svg|ico|jpg)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${DJANGO_API_URL}/api/:path*/`,
      },
    ];
  },
};

export default nextConfig;
