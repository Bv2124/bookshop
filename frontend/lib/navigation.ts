// Redirect-target helpers shared by the login/register pages and anything
// else that honours a ``?next=`` query param.

/**
 * Return ``raw`` only when it is a same-origin path, else ``fallback``.
 *
 * Accepts "/books/3" or "/checkout?type=book&id=3"; rejects absolute URLs
 * ("https://evil.example"), protocol-relative ones ("//evil.example", and the
 * "/\evil" spelling browsers normalise to the same thing) and anything with
 * a scheme ("javascript:alert(1)"). Without this, ``/login?next=https://…``
 * would land a freshly signed-in user off-site.
 */
export function safeNext(
  raw: string | null | undefined,
  fallback = "/library"
): string {
  if (!raw) return fallback;
  const value = raw.trim();
  if (!value.startsWith("/")) return fallback;
  if (value.startsWith("//") || value.startsWith("/\\")) return fallback;
  // "/foo:bar" is a valid path, but a scheme can't follow a leading slash
  // anyway — the real risk is control characters or an encoded "//" that a
  // browser might unwrap. Keep the check simple and strict.
  if (/[\u0000-\u001f\s]/.test(value)) return fallback;
  return value;
}
