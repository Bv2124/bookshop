// Small client-side form checks. The server re-validates everything; these only
// catch typos before a round trip.

/** A deliberately loose "looks like an email" check: one @, a dot in the domain, no spaces. */
export function isValidEmail(value: string): boolean {
  const v = value.trim();
  return v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(v);
}
