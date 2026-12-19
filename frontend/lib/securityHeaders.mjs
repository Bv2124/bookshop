// Security headers for next.config.mjs, kept in a plain .mjs module (no TypeScript,
// no path aliases) so the config can import it and vitest can test it.

/**
 * Reduce an env-provided URL to its origin ("https://api.example.com/x" ->
 * "https://api.example.com"). Anything empty or unparseable yields null so a
 * typo in an env var never produces a malformed CSP.
 * @param {string | undefined | null} value
 * @returns {string | null}
 */
export function originOf(value) {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

/**
 * Build the Content-Security-Policy string. Each directive is explained inline.
 * @param {{ extraOrigins?: Array<string | undefined | null> }} [opts]
 *   Backend / media origins (NEXT_PUBLIC_API_URL, NEXT_PUBLIC_MEDIA_ORIGIN, the
 *   Django proxy target). Same-origin /api traffic is already covered by 'self'.
 */
export function buildCsp(opts = {}) {
  const extra = [
    ...new Set((opts.extraOrigins ?? []).map(originOf).filter((o) => o !== null)),
  ];
  const withExtra = (...base) => [...base, ...extra].join(" ");

  const directives = [
    // Anything not listed below may only come from our own origin.
    "default-src 'self'",
    // Next's App Router streams inline <script> blocks (RSC payload, the no-flash
    // theme snippet), hence 'unsafe-inline'. Third-party scripts: Razorpay's
    // checkout.js and Google Identity Services (the "Continue with Google" button).
    // No 'unsafe-eval': pdf.js falls back to a non-eval path.
    "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com https://accounts.google.com/gsi/client",
    // Tailwind output is a file, but React `style={}` attributes are inline styles.
    // Google's button ships its own stylesheet.
    "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
    // Covers may live on the API origin or a CDN (any https host); data:/blob: are
    // used for placeholders and object-URL previews.
    `img-src ${withExtra("'self'", "data:", "blob:", "https:")}`,
    // <audio>/<video>: our own proxy, a CDN or external https video, and blob:
    // for locally stored (offline) copies.
    `media-src ${withExtra("'self'", "blob:", "https:")}`,
    "font-src 'self' data:",
    // fetch/XHR/sendBeacon: our own origin (the /api proxy), Razorpay's API and
    // metrics endpoint, and the separate API/media origin when one is configured.
    `connect-src ${withExtra(
      "'self'",
      "https://api.razorpay.com",
      "https://lumberjack.razorpay.com",
      "https://accounts.google.com/gsi/"
    )}`,
    // Embedded content: Razorpay's checkout iframe, Google's sign-in button/prompt
    // frame and the supported video hosts.
    "frame-src https://accounts.google.com/gsi/ https://api.razorpay.com https://checkout.razorpay.com https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com",
    // The pdf.js worker is a same-origin file; blob: covers bundler-made workers.
    "worker-src 'self' blob:",
    // No <object>/<embed>/applet plugins at all.
    "object-src 'none'",
    // A stray <base> tag cannot redirect relative URLs elsewhere.
    "base-uri 'self'",
    // Forms may only post back to us.
    "form-action 'self'",
    // Nobody may frame the site (clickjacking); the modern twin of X-Frame-Options.
    "frame-ancestors 'none'",
  ];
  return directives.join("; ");
}

/**
 * The full header list for `headers()` on every route.
 * @param {{ production: boolean, extraOrigins?: Array<string | undefined | null> }} opts
 * @returns {Array<{ key: string, value: string }>}
 */
export function securityHeaders({ production, extraOrigins = [] }) {
  const list = [
    // Never let the browser guess a MIME type (stops script-as-image tricks).
    { key: "X-Content-Type-Options", value: "nosniff" },
    // Send only the origin to other sites, and nothing on downgrade.
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // Features we never use stay off; payment is allowed for our own origin.
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(self)",
    },
    // Legacy clickjacking guard for browsers that ignore frame-ancestors.
    { key: "X-Frame-Options", value: "DENY" },
  ];
  if (production) {
    // HSTS is ignored over plain http and would pin localhost in dev, so
    // production only. One year, no preload/includeSubDomains (not ours to decide).
    list.push({ key: "Strict-Transport-Security", value: "max-age=31536000" });
    // Dev needs eval + HMR websockets, which this policy forbids: production only.
    list.push({ key: "Content-Security-Policy", value: buildCsp({ extraOrigins }) });
  }
  return list;
}
