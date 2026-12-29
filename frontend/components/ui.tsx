import Link from "next/link";
import type { ReactNode } from "react";
import LoaderArt from "./LoaderArt";

// Small shared style primitives so the look stays consistent across pages.
// Each primitive carries its own dark: variants so theming the whole app is
// centralized here (plus the CSS variables in globals.css).

// One button system for the whole site: rounded-lg everywhere, 44px tall on touch
// screens (Fitts's law) and 36px from `sm` up where a mouse is likely.
export const btn =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-9";
export const btnPrimary = `${btn} bg-zinc-900 text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white`;
/** The ONE conversion action on a screen (Buy, Pay, Start reading free): larger and
 *  in the brand violet, reserved so it stands out (Von Restorff). Use sparingly:
 *  at most one per view. */
export const btnCta =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-violet-600 px-6 py-3 text-base font-semibold text-white shadow-md shadow-violet-600/25 transition-colors hover:bg-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-violet-500 dark:hover:bg-violet-400 dark:focus-visible:ring-offset-zinc-900";
/** Text-style secondary action that still has a full touch target. */
export const btnLink =
  "inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-medium text-zinc-700 underline-offset-4 hover:underline dark:text-zinc-300 sm:min-h-9";
export const btnSecondary = `${btn} border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800`;
// Destructive actions (admin deletes). Slightly deeper red in dark mode so
// white text keeps its contrast on a dark page.
export const btnDanger = `${btn} bg-red-600 text-white hover:bg-red-500 dark:bg-red-700 dark:hover:bg-red-600`;

export const input =
  "block w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none placeholder:text-zinc-500 focus-visible:border-zinc-900 focus-visible:ring-2 focus-visible:ring-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-400 dark:focus-visible:border-zinc-400 dark:focus-visible:ring-zinc-400";

export const label = "block text-sm font-medium text-zinc-700 mb-1 dark:text-zinc-300";

/** Helper/secondary copy. zinc-500 (not 400) keeps AA contrast on white. */
export const muted = "text-zinc-500 dark:text-zinc-400";

export const card =
  "rounded-lg border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900";

const backTone = {
  // Follows the site theme (page backgrounds).
  default: {
    link: "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/70 dark:hover:text-zinc-100",
    chip: "border-violet-600 bg-violet-600 text-white shadow-sm shadow-violet-600/25 group-hover:border-violet-500 group-hover:bg-violet-500 dark:border-violet-500 dark:bg-violet-500 dark:group-hover:border-violet-400 dark:group-hover:bg-violet-400",
  },
  // Always-white surfaces (e.g. the home quiz card) that ignore dark mode.
  light: {
    link: "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900",
    chip: "border-violet-600 bg-violet-600 text-white shadow-sm shadow-violet-600/25 group-hover:border-violet-500 group-hover:bg-violet-500",
  },
  // Dark full-screen players.
  onDark: {
    link: "text-white/75 hover:bg-white/10 hover:text-white",
    chip: "border-violet-500 bg-violet-500 text-white shadow-sm shadow-violet-900/40 group-hover:border-violet-400 group-hover:bg-violet-400",
  },
} as const;

/** The one "go back" control for the whole site: a round chevron chip plus a
 *  label, so every back link looks and behaves the same. Pass `href` for a link
 *  or `onClick` for an in-page step back. Long labels are truncated. */
export function BackLink({
  href,
  onClick,
  children,
  tone = "default",
  className = "",
}: {
  href?: string;
  onClick?: () => void;
  children: ReactNode;
  tone?: keyof typeof backTone;
  className?: string;
}) {
  const t = backTone[tone];
  const cls = `group inline-flex min-h-11 max-w-full items-center gap-2 rounded-full py-1 pl-1 pr-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 sm:min-h-9 ${t.link} ${className}`;
  const body = (
    <>
      <span
        aria-hidden="true"
        className={`grid size-7 shrink-0 place-items-center rounded-full border transition-transform duration-200 ease-out group-hover:-translate-x-0.5 ${t.chip}`}
      >
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="size-4">
          <path d="M12 15 7 10l5-5" />
        </svg>
      </span>
      <span className="truncate">{children}</span>
    </>
  );
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {body}
    </button>
  );
}

export function Spinner() {
  return (
    <span
      className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
      role="status"
      aria-label="Loading"
    />
  );
}

/** Whole-block loading state for BLOCKING work (session check, checkout, submits).
 *  Content that can show cached data or a skeleton should use <Skeleton /> instead.
 *  The animated Vaasi mark (public/vaasi-loading-loop.webp), a transparent WebP.
 *  In dark mode it is inverted and hue-rotated so the logo turns light. (The
 *  multiply/screen blend classes date from the old opaque GIF; on transparent
 *  pixels they have no effect.) It plays
 *  even when the OS asks for reduced motion: that flag is often set by Windows
 *  "Animation effects: off" (power saver, remote desktop) rather than by a person who
 *  needs it, and this is a small, brief loader rather than page-scale movement. Keep
 *  the small <Spinner /> for buttons and inline waits. */
export function PageLoader({
  label = "Loading…",
  className = "",
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center py-6 text-zinc-500 dark:text-zinc-400 ${className}`}
    >
      <LoaderArt label={label} />
    </div>
  );
}

export function Alert({
  kind = "error",
  children,
}: {
  kind?: "error" | "info";
  children: React.ReactNode;
}) {
  const styles =
    kind === "error"
      ? "border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
      : "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-300";
  return (
    <div className={`rounded-md border px-4 py-3 text-sm ${styles}`}>
      {children}
    </div>
  );
}

export function Badge({
  children,
  tone = "zinc",
}: {
  children: React.ReactNode;
  tone?: "green" | "red" | "zinc" | "amber" | "blue" | "violet" | "outline";
}) {
  // Meaning is fixed site-wide (Law of similarity): green = live/OK, amber = needs
  // attention / pending, red = error/blocked only, zinc = neutral (e.g. Draft),
  // blue = informational (e.g. offline), violet = owned/brand, outline = roles/labels.
  const tones = {
    green: "bg-green-100 text-green-700 dark:bg-green-950/50 dark:text-green-300",
    red: "bg-red-100 text-red-600 dark:bg-red-950/50 dark:text-red-300",
    zinc: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300",
    amber: "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
    blue: "bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300",
    violet: "bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300",
    outline: "border border-zinc-300 text-zinc-600 dark:border-zinc-600 dark:text-zinc-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

/** A pulsing placeholder block. Size it with className so it matches the content
 *  it stands in for (aspect ratio / height) and the page doesn't jump when data lands. */
export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-md bg-zinc-200 dark:bg-zinc-800 ${className}`}
    />
  );
}

/** Failed-load state with a retry button wired to the hook's `reload`. */
export function LoadError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="space-y-3">
      <Alert>{message}</Alert>
      <button type="button" className={btnSecondary} onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}
