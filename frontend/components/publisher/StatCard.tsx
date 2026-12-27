import { card } from "@/components/ui";

/** KPI tile in the same shell as PageKit's StatCard (accent bar, card, fade-up), for values
 *  that are already formatted (ReactNode) rather than a number to count up. `accent` marks
 *  the headline tile with a coloured bar; `index` staggers its entrance. */
export default function StatCard({
  label,
  value,
  hint,
  accent = false,
  index = 0,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  accent?: boolean;
  index?: number;
}) {
  return (
    <div
      style={{ animationDelay: `${index * 50}ms` }}
      className={`${card} anim-fade-up h-full overflow-hidden p-5 transition-shadow duration-300 hover:shadow-md`}
    >
      <div
        aria-hidden="true"
        className={`mb-3 h-1 w-10 rounded-full ${accent ? "bg-teal-500" : "bg-zinc-300 dark:bg-zinc-700"}`}
      />
      <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">{label}</p>
      <p className="mt-1 text-3xl font-bold tracking-tight text-zinc-900 tabular-nums dark:text-zinc-100">{value}</p>
      {hint && <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{hint}</p>}
    </div>
  );
}
