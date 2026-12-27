"use client";

import Link from "next/link";
import { getFunnel, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { friendlyError } from "@/lib/errors";
import { barWidth, formatRate, funnelIsEmpty, funnelLabel } from "@/lib/funnel";
import { LoadError, Skeleton } from "@/components/ui";
import { DashCard, Meter } from "@/components/PageKit";

const DAYS = 30;
const PERIOD = `Last ${DAYS} days`;
const COMPLETION_LABEL = { read: "Finished reading", listen: "Finished listening", watch: "Finished watching" } as const;
const COMPLETION_COLOR = { read: "bg-indigo-500", listen: "bg-violet-500", watch: "bg-rose-500" } as const;
const FUNNEL_COLORS = ["bg-indigo-500", "bg-violet-500", "bg-emerald-500"];

const num = (n: number) => n.toLocaleString("en-IN");

/** Analytics tiles for the admin dashboard (GET /admin/analytics/funnel/): the
 *  view -> checkout -> purchase funnel, top viewed books, free samples, finishing
 *  rate and site health. Returns a fragment so each tile sits directly in the
 *  dashboard's grid next to the other cards. `start` offsets the entrance stagger. */
export default function FunnelCards({ start = 0 }: { start?: number }) {
  const { data, error, loading, reload } = useApiData(paths.funnel(DAYS), () => getFunnel(DAYS));

  if (loading) {
    return (
      <>
        <DashCard title="Sales funnel" meta={PERIOD} index={start} className="lg:col-span-2">
          <div className="space-y-4">
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-4/5" />
            <Skeleton className="h-6 w-3/5" />
          </div>
        </DashCard>
        <DashCard title="Top viewed books" meta={PERIOD} index={start + 1}>
          <div className="space-y-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-4/6" />
          </div>
        </DashCard>
      </>
    );
  }

  if (error || !data) {
    return (
      <DashCard title="Sales funnel" meta={PERIOD} index={start} className="lg:col-span-3">
        <LoadError message={friendlyError(error, "Couldn't load the funnel.")} onRetry={reload} />
      </DashCard>
    );
  }

  const max = Math.max(0, ...data.funnel.map((s) => s.visitors));
  const empty = funnelIsEmpty(data.funnel);
  const completion = data.completion?.some((c) => c.started > 0) ? data.completion : null;
  let i = start;

  return (
    <>
      <DashCard title="Sales funnel" meta={PERIOD} index={i++} className="lg:col-span-2" id="funnel">
        {empty ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">No activity recorded in the last {DAYS} days yet.</p>
        ) : (
          <ol className="space-y-4 text-sm">
            {data.funnel.map((step, n) => (
              <li key={step.name}>
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 text-zinc-600 dark:text-zinc-400">
                  <span>{funnelLabel(step.name)}</span>
                  <span>
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">{num(step.visitors)}</span>{" "}
                    visitors
                    {n > 0 && (
                      <>
                        {" · "}
                        {formatRate(step.rate_from_previous)} of previous · {formatRate(step.rate_from_first)} of first
                      </>
                    )}
                  </span>
                </div>
                <Meter pct={barWidth(step.visitors, max)} color={FUNNEL_COLORS[n % FUNNEL_COLORS.length]} delay={n * 120} />
              </li>
            ))}
          </ol>
        )}
      </DashCard>

      <DashCard title="Top viewed books" meta={PERIOD} index={i++}>
        {data.top_viewed_books.length === 0 ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">No book views yet.</p>
        ) : (
          <ol className="space-y-1 text-sm">
            {data.top_viewed_books.slice(0, 5).map((b, n) => (
              <li key={b.book_id}>
                <Link
                  href={`/books/${b.book_id}`}
                  className="group -mx-2 flex items-center gap-3 rounded-md px-2 py-1.5 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
                >
                  <span className="w-4 shrink-0 text-xs font-semibold text-zinc-400">{n + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-zinc-700 transition-transform duration-200 group-hover:translate-x-0.5 dark:text-zinc-300">
                    {b.title}
                  </span>
                  <span className="shrink-0 font-semibold text-zinc-900 dark:text-zinc-100">{num(b.views)}</span>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </DashCard>

      {completion && (
        <DashCard title="Finishing rate" meta="Started → finished" index={i++}>
          <ul className="space-y-4 text-sm">
            {completion.map((c, n) => (
              <li key={c.format}>
                <div className="mb-1.5 flex justify-between gap-3 text-zinc-600 dark:text-zinc-400">
                  <span>{COMPLETION_LABEL[c.format]}</span>
                  <span>
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">{num(c.completed)}</span> of{" "}
                    {num(c.started)} · {formatRate(c.rate)}
                  </span>
                </div>
                <Meter pct={barWidth(c.completed, c.started)} color={COMPLETION_COLOR[c.format]} delay={n * 120} />
              </li>
            ))}
          </ul>
        </DashCard>
      )}

      {data.preview && (
        <DashCard title="Free samples" meta={PERIOD} index={i++}>
          <ol className="space-y-4 text-sm">
            {data.preview.steps.map((step, n) => {
              const first = data.preview!.steps[0]?.visitors ?? 0;
              return (
                <li key={step.name}>
                  <div className="mb-1.5 flex justify-between gap-3 text-zinc-600 dark:text-zinc-400">
                    <span>{funnelLabel(step.name)}</span>
                    <span>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">{num(step.visitors)}</span>
                      {n > 0 && <> · {formatRate(step.rate_from_first)}</>}
                    </span>
                  </div>
                  <Meter pct={barWidth(step.visitors, first)} color="bg-amber-500" delay={n * 120} thin />
                </li>
              );
            })}
          </ol>
          <p className="mt-4 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            Bought after opening a sample:{" "}
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
              {formatRate(data.preview.buy_rate.peeked.rate)}
            </span>{" "}
            of {num(data.preview.buy_rate.peeked.viewers)}. Without one:{" "}
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
              {formatRate(data.preview.buy_rate.not_peeked.rate)}
            </span>{" "}
            of {num(data.preview.buy_rate.not_peeked.viewers)}.
          </p>
        </DashCard>
      )}

      <DashCard title="Site health" meta={PERIOD} index={i++}>
        <div className="flex items-center gap-4">
          <span className="relative flex h-3 w-3 shrink-0">
            {data.client_errors > 0 && (
              <span className="anim-ping absolute inline-flex h-full w-full rounded-full bg-red-400" />
            )}
            <span
              className={`relative inline-flex h-3 w-3 rounded-full ${
                data.client_errors > 0 ? "bg-red-500" : "bg-emerald-500"
              }`}
            />
          </span>
          <div>
            <p
              className={`text-3xl font-bold tracking-tight ${
                data.client_errors > 0 ? "text-red-700 dark:text-red-400" : "text-zinc-900 dark:text-zinc-100"
              }`}
            >
              {num(data.client_errors)}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {data.client_errors > 0 ? "Client errors reported by browsers" : "No client errors reported"}
            </p>
          </div>
        </div>
      </DashCard>
    </>
  );
}
