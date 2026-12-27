import { passwordChecks } from "@/lib/validation";

/** Live checklist under a new-password field: each rule ticks as it's met
 *  (feedback before the round trip, instead of a server error after it). */
export default function PasswordRules({
  id,
  password,
  username,
  email,
}: {
  id: string;
  password: string;
  username?: string;
  email?: string;
}) {
  const checks = passwordChecks(password, { username, email });
  return (
    <ul id={id} className="mt-1.5 space-y-0.5 text-xs" aria-live="polite">
      {checks.map((c) => (
        <li
          key={c.label}
          className={
            c.ok
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-zinc-500 dark:text-zinc-400"
          }
        >
          <span aria-hidden="true" className="inline-block w-4">
            {c.ok ? "✓" : "○"}
          </span>
          {c.label}
          <span className="sr-only">{c.ok ? " (done)" : " (not yet)"}</span>
        </li>
      ))}
      <li className="text-zinc-500 dark:text-zinc-400">
        <span aria-hidden="true" className="inline-block w-4">·</span>
        Avoid common passwords like &ldquo;password123&rdquo;
      </li>
    </ul>
  );
}
