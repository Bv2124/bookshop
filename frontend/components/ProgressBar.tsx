export default function ProgressBar({
  percent,
  label = "Progress",
}: {
  percent: number;
  /** Accessible name for the bar (screen readers announce "<label>, 42%"). */
  label?: string;
}) {
  const pct = Math.max(0, Math.min(100, percent));
  return (
    <div className="flex items-center gap-2">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
      >
        <div
          className="h-full rounded-full bg-emerald-500 transition-all dark:bg-emerald-400"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span
        aria-hidden
        className="w-9 shrink-0 text-right text-xs text-zinc-500 dark:text-zinc-400"
      >
        {Math.round(pct)}%
      </span>
    </div>
  );
}
