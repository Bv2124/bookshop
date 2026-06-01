/** @type {import('next').NextConfig} */

// Where the Django REST API lives. Override with DJANGO_API_URL in the
// environment if your backend runs somewhere other than the dev default.
const DJANGO_API_URL = process.env.DJANGO_API_URL || "http://127.0.0.1:8000";

const nextConfig = {
  reactStrictMode: true,
  // Django's DRF router serves URLs WITH a trailing slash (e.g. /api/books/).
  // Don't let Next 308-redirect the slash away before the rewrite runs.
  skipTrailingSlashRedirect: true,
  // Proxy every /api/* request to Django so the browser only ever talks to
  // the Next.js origin. This sidesteps CORS entirely in development.
  // Note: :path* drops the trailing slash, so we append one in the
  // destination — every DRF endpoint we call ends in a slash, and Django's
  // APPEND_SLASH would otherwise 301-redirect (looping the proxy).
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
