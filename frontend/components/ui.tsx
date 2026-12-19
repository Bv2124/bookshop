import LoaderArt from "./LoaderArt";

// Small shared style primitives so the look stays consistent across pages.
// Each primitive carries its own dark: variants so theming the whole app is
// centralized here (plus the CSS variables in globals.css).

export const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-md px-3.5 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60";
export const btnPrimary = `${btn} bg-zinc-900 text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white`;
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
 *  The animated Vaasi mark (public/vaasi-loading-loop.gif).
 *  The GIF has an opaque white background, so it is blended away: `multiply` drops
 *  the white onto the page colour in light mode; in dark mode it is inverted
 *  (white -> black, logo -> light) and `screen`-blended so black vanishes. It plays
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
  tone?: "green" | "red" | "zinc" | "amber";
}) {
  const tones = {
    green: "bg-green-100 text-green-700 dark:bg-green-950/50 dark:text-green-300",
    red: "bg-red-100 text-red-600 dark:bg-red-950/50 dark:text-red-300",
    zinc: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300",
    amber: "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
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
