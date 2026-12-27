// Small client-side form checks. The server re-validates everything; these only
// catch typos before a round trip.

/** A deliberately loose "looks like an email" check: one @, a dot in the domain, no spaces. */
export function isValidEmail(value: string): boolean {
  const v = value.trim();
  return v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(v);
}

/** Django's username rule (UnicodeUsernameValidator): letters, digits and
 *  @ . + - _ only, up to 150 characters. Returns the problem, or null. */
export function usernameProblem(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (v.length > 150) return "Keep it under 150 characters.";
  if (!/^[\p{L}\p{N}@.+\-_]+$/u.test(v)) return "Use only letters, numbers and @ . + - _ (no spaces).";
  return null;
}

export interface PasswordCheck {
  label: string;
  ok: boolean;
}

/** The server's password rules (AUTH_PASSWORD_VALIDATORS) as a live checklist.
 *  "Not a common password" can't be checked here; the server still does. */
export function passwordChecks(
  password: string,
  ctx: { username?: string; email?: string } = {}
): PasswordCheck[] {
  const p = password.toLowerCase();
  const parts = [ctx.username ?? "", (ctx.email ?? "").split("@")[0]]
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 3);
  return [
    { label: "At least 8 characters", ok: password.length >= 8 },
    { label: "Not only numbers", ok: password.length > 0 && !/^\d+$/.test(password) },
    {
      label: parts.length ? "Doesn't contain your username or email" : "Not too similar to your username or email",
      ok: password.length > 0 && parts.every((s) => !p.includes(s) && !s.includes(p)),
    },
  ];
}
