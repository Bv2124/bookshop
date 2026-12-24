"use client";

import Link from "next/link";
import { getFunnel, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { friendlyError } from "@/lib/errors";
import { barWidth, formatRate, funnelIsEmpty, funnelLabel } from "@/lib/funnel";
import { card, LoadError, Skeleton } from "@/components/ui";

const DAYS = 30;

/** Admin dashboard card: view -> checkout -> purchase funnel, top viewed books and
 *  client errors for the last 30 days (GET /admin/analytics/funnel/). */
export default function FunnelPanel() {
  const { data, error, loading, reload } = useApiData(paths.funnel(DAYS), () => getFunnel(DAYS));

  return (
    <section className={`${card} mt-6 p-5`} aria-labelledby="funnel-heading">
      <h2 id="funnel-heading" className="mb-3 text-sm font-semibold text-zinc-700 dark:text-zinc-300">
        Funnel ({DAYS} days)
      </h2>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-4/5" />
          <Skeleton className="h-6 w-3/5" />
        </div>
      ) : error || !data ? (
        <LoadError message={friendlyError(error, "Couldn't load the funnel.")} onRetry={reload} />
      ) : funnelIsEmpty(data.funnel) && data.client_errors === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          No activity recorded in the last {DAYS} days yet.
        </p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
          <div>
            <ol className="space-y-3 text-sm">
              {data.funnel.map((step) => {
                const max = Math.max(...data.funnel.map((s) => s.visitors));
                return (
                  <li key={step.name}>
                    <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-zinc-600 dark:text-zinc-400">
                      <span>{funnelLabel(step.name)}</span>
                      <span>
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">
                          {step.visitors.toLocaleString("en-IN")}
                        </span>{" "}
                        visitors · {formatRate(step.rate_from_previous)} of previous ·{" "}
                        {formatRate(step.rate_from_first)} of first
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800" aria-hidden="true">
                      <div
                        className="h-full rounded-full bg-zinc-900 dark:bg-zinc-300"
                        style={{ width: `${barWidth(step.visitors, max)}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ol>
            {data.preview && (
              <div className="mt-4 text-sm text-zinc-600 dark:text-zinc-400">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  Free samples
                </h3>
                <ol className="space-y-1">
                  {data.preview.steps.map((step) => (
                    <li key={step.name} className="flex justify-between gap-3">
                      <span>{funnelLabel(step.name)}</span>
                      <span>
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">
                          {step.visitors.toLocaleString("en-IN")}
                        </span>{" "}
                        · {formatRate(step.rate_from_first)}
                      </span>
                    </li>
                  ))}
                </ol>
                <p className="mt-2">
                  Book-page viewers who bought: {formatRate(data.preview.buy_rate.peeked.rate)} of{" "}
                  {data.preview.buy_rate.peeked.viewers.toLocaleString("en-IN")} who opened a sample,{" "}
                  {formatRate(data.preview.buy_rate.not_peeked.rate)} of{" "}
                  {data.preview.buy_rate.not_peeked.viewers.toLocaleString("en-IN")} who didn&apos;t.
                </p>
              </div>
            )}

            <p className="mt-4 text-sm text-zinc-600 dark:text-zinc-400">
              Client errors:{" "}
              <span
                className={`font-semibold ${
                  data.client_errors > 0 ? "text-red-700 dark:text-red-400" : "text-zinc-900 dark:text-zinc-100"
                }`}
              >
                {data.client_errors.toLocaleString("en-IN")}
              </span>
            </p>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              Top viewed books
            </h3>
            {data.top_viewed_books.length === 0 ? (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">No book views yet.</p>
            ) : (
              <ul className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
                {data.top_viewed_books.slice(0, 5).map((b) => (
                  <li key={b.book_id} className="flex items-center justify-between gap-3 py-1.5">
                    <Link
                      href={`/books/${b.book_id}`}
                      className="min-w-0 truncate text-zinc-700 hover:underline dark:text-zinc-300"
                    >
                      {b.title}
                    </Link>
                    <span className="shrink-0 font-medium text-zinc-900 dark:text-zinc-100">{b.views}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
