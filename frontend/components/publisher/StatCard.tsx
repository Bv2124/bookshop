export default function StatCard({
  label,
  value,
  hint,
  accent = false,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  accent?: boolean;
}) {
  return (
    <div
      className={`rounded-lg border p-4 shadow-sm ${
        accent
          ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
          : "border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
      }`}
    >
      <p className={`text-xs font-medium uppercase tracking-wide ${accent ? "opacity-80" : "text-zinc-500 dark:text-zinc-400"}`}>
        {label}
      </p>
      <p className={`mt-1 text-2xl font-bold ${accent ? "" : "text-zinc-900 dark:text-zinc-100"}`}>{value}</p>
      {hint && <p className={`mt-0.5 text-xs ${accent ? "opacity-80" : "text-zinc-500 dark:text-zinc-400"}`}>{hint}</p>}
    </div>
  );
}
