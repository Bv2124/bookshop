"use client";

import Link from "next/link";
import { continueEntries, type GuestEntry, type GuestKind } from "@/lib/guestShelf";
import BookCover, { thumbOf } from "@/components/BookCover";
import { useGuestShelf } from "@/components/home/GuestBookmarkButton";

const KIND_LABEL: Record<GuestKind, string> = {
  bookmark: "🔖 Saved for later",
  read: "📖 You peeked inside",
  listen: "🎧 You heard a clip",
  watch: "🎬 You watched a clip",
};

/** Entries to show, or none: the home page uses this to choose between this row
 *  and the first-visit strip. */
export function useGuestContinue(): GuestEntry[] {
  return continueEntries(useGuestShelf());
}

/**
 * "Continue" for signed-out visitors who have been here before: what they saved
 * or previewed in this browser, with a quiet nudge to sync it with an account.
 */
export default function GuestContinueRow({ entries, signupHref }: { entries: GuestEntry[]; signupHref: string }) {
  if (entries.length === 0) return null;
  return (
    <section aria-labelledby="guest-continue-heading" className="anim-fade-up space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id="guest-continue-heading" className="text-xl font-bold text-zinc-900 dark:text-white">
          Continue
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Saved in this browser.{" "}
          <Link href={signupHref} className="font-semibold text-violet-700 underline-offset-4 hover:underline dark:text-emerald-300">
            Create a free account to sync across devices
          </Link>
        </p>
      </div>
      <ul className="flex snap-x gap-4 overflow-x-auto pb-2 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {entries.map(({ book, kind }, n) => (
          <li
            key={book.id}
            style={{ animationDelay: `${80 + n * 60}ms` }}
            className="anim-fade-up flex w-64 shrink-0 snap-start gap-3 rounded-xl border border-zinc-200 bg-white/80 p-3 shadow-sm backdrop-blur transition duration-300 hover:-translate-y-0.5 hover:shadow-md dark:border-white/10 dark:bg-white/5"
          >
            <Link href={`/books/${book.id}`} className="shrink-0" aria-label={`Open ${book.title}`}>
              <BookCover src={thumbOf({ cover_image: book.cover_image ?? null, cover_thumb: book.cover_thumb })} title={book.title} className="h-24 w-[4.5rem] rounded-md" />
            </Link>
            <div className="flex min-w-0 flex-1 flex-col">
              <p className="line-clamp-2 text-sm font-semibold leading-snug text-zinc-900 dark:text-white">{book.title}</p>
              <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">{KIND_LABEL[kind]}</p>
              <Link
                href={`/books/${book.id}`}
                className="mt-auto inline-flex items-center justify-center gap-1 rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                Pick up where you left off
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
