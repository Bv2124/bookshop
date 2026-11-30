// Deployment-specific site settings, read once from NEXT_PUBLIC_* env vars
// (inlined at build time, so safe to use in client components).

/** Public origin of the storefront — the base for OG/Twitter image URLs.
 *  Set NEXT_PUBLIC_SITE_URL on a domain move. */
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || "https://bookshop-nu-three.vercel.app";

/** Where customers write for help/refunds. Empty when unset — render
 *  contact links only when this is truthy. */
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "";
