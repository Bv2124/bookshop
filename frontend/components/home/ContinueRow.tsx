"use client";

import Link from "next/link";
import { getLibrary, getStreak, listWishlist, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { useAuth } from "@/lib/auth";
import { ticketPrefetchProps } from "@/lib/mediaTicket";
import { hasProgress, isInProgress, MEDIA, resumeMedium, streakLabel } from "@/lib/resume";
import BookCover, { thumbOf } from "@/components/BookCover";
import ProgressBar from "@/components/ProgressBar";
import { Skeleton } from "@/components/ui";

const RECENT = { ordering: "recent", page_size: 6 } as const;

/**
 * "Continue" row at the top of the home page for signed-in readers: what they
 * opened last (with a button into the right reader), their reading streak and, if
 * any, a nudge to the wishlist. Renders nothing for visitors or when there is
 * nothing to resume. Each query is a cached hook, so it paints instantly on a revisit.
 */
export default function ContinueRow() {
  const { user } = useAuth();
  const library = useApiData(user ? paths.library(RECENT) : null, () => getLibrary(RECENT));
  const streak = useApiData(user ? paths.streak() : null, getStreak);
  const wishlist = useApiData(user ? paths.wishlist() : null, () => listWishlist());

  if (!user) return null;

  const entries = (library.data?.results ?? []).filter(isInProgress).slice(0, 6);
  const streakText = streakLabel(streak.data?.current_streak);
  const wished = wishlist.data?.count ?? 0;

  if (library.loading) {
    return (
      <section aria-label="Continue" className="space-y-3">
        <Skeleton className="h-6 w-40" />
        <div className="flex gap-4 overflow-hidden">
          <Skeleton className="h-28 w-64 shrink-0 rounded-xl" />
          <Skeleton className="h-28 w-64 shrink-0 rounded-xl" />
        </div>
      </section>
    );
  }
  if (entries.length === 0 && !streakText) return null;

  return (
    <section aria-labelledby="continue-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="continue-heading" className="text-xl font-bold text-zinc-900 dark:text-white">
          Continue
        </h2>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {streakText && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-3 py-1 font-semibold text-orange-800 dark:bg-orange-950/50 dark:text-orange-300"
              title={`Longest streak: ${streak.data?.longest_streak ?? 0} days`}
            >
              <span aria-hidden="true">🔥</span> {streakText}
            </span>
          )}
          {wished > 0 && (
            <Link
              href="/wishlist"
              className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-3 py-1 font-medium text-rose-800 hover:bg-rose-200 dark:bg-rose-950/50 dark:text-rose-300"
            >
              <span aria-hidden="true">♥</span> {wished} in your wishlist
            </Link>
          )}
        </div>
      </div>

      {entries.length > 0 && (
        <ul className="flex snap-x gap-4 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {entries.map(({ book, progress }) => {
            const m = resumeMedium({ book, progress });
            const info = m ? MEDIA[m] : null;
            return (
              <li
                key={book.id}
                className="flex w-72 shrink-0 snap-start gap-3 rounded-xl border border-zinc-200 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-white/5"
              >
                <Link href={`/books/${book.id}`} className="shrink-0" aria-label={`Open ${book.title}`}>
                  <BookCover src={thumbOf(book)} title={book.title} className="h-24 w-[4.5rem] rounded-md" />
                </Link>
                <div className="flex min-w-0 flex-1 flex-col">
                  <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">{book.title}</p>
                  <div className="mt-1">
                    <ProgressBar percent={progress?.percent ?? 0} label={`Progress in ${book.title}`} />
                  </div>
                  {m && info ? (
                    <Link
                      href={`${info.href}/${book.id}`}
                      className="mt-auto inline-flex items-center justify-center gap-1 rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
                      {...ticketPrefetchProps(book.id, info.kind)}
                    >
                      <span aria-hidden="true">{info.icon}</span>{" "}
                      {hasProgress(m, progress) ? info.resume : info.start}
                    </Link>
                  ) : (
                    <Link href={`/books/${book.id}`} className="mt-auto text-sm font-medium underline">
                      Open
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
