"use client";

import { useMemo } from "react";
import Link from "next/link";
import type { Book } from "@/lib/types";
import { priceLabel } from "@/lib/format";
import { pickStarters, type StarterMode as Mode } from "@/lib/homeShelves";
import BookCover, { thumbOf } from "@/components/BookCover";
import PreviewPlayer from "@/components/media/PreviewPlayer";
import PeekButton from "@/components/sample/PeekButton";
import GuestBookmarkButton from "@/components/home/GuestBookmarkButton";

const MODE_LABEL: Record<Mode, { badge: string; hint: (b: Book) => string }> = {
  read: { badge: "📖 Read", hint: (b) => `${b.sample_pages ?? 5} free pages · ~5 min` },
  listen: { badge: "🎧 Listen", hint: () => "30-sec free listen" },
  watch: { badge: "🎬 Watch", hint: () => "30-sec free clip" },
};

/**
 * First-visit replacement for the "Continue" shelf: a strip of instant, no-sign-up
 * previews so a new visitor has something to try in the first screen.
 */
export default function StartHereStrip({ books, signupHref }: { books: Book[]; signupHref: string }) {
  const starters = useMemo(() => pickStarters(books), [books]);
  if (starters.length === 0) return null;

  return (
    <section aria-labelledby="start-here-heading" className="anim-fade-up space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="start-here-heading" className="text-xl font-bold text-zinc-900 dark:text-white">
            Start here: 5-minute free previews
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No sign-up. Read the opening pages, hear a chapter begin or watch a clip.
          </p>
        </div>
        <Link href={signupHref} className="text-sm font-semibold text-violet-700 underline-offset-4 hover:underline dark:text-emerald-300">
          Free account, first pick on us →
        </Link>
      </div>

      <ul className="flex snap-x gap-4 overflow-x-auto pb-2 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {starters.map(({ book, mode }, n) => (
          <li
            key={book.id}
            style={{ animationDelay: `${80 + n * 60}ms` }}
            className="anim-fade-up flex w-72 shrink-0 snap-start flex-col gap-3 rounded-2xl border border-zinc-200 bg-white/90 p-3 shadow-sm backdrop-blur dark:border-white/10 dark:bg-white/5"
          >
            {mode === "watch" ? (
              <PreviewPlayer book={book} kind="video" />
            ) : (
              <div className="flex gap-3">
                <Link href={`/books/${book.id}`} className="shrink-0" aria-label={`Open ${book.title}`}>
                  <BookCover src={thumbOf(book)} title={book.title} className="h-24 w-[4.5rem] rounded-md shadow ring-1 ring-black/10" />
                </Link>
                <div className="min-w-0 flex-1">
                  <span className="inline-block rounded-full bg-violet-600/10 px-2 py-0.5 text-[11px] font-bold text-violet-800 dark:bg-white/10 dark:text-emerald-300">
                    {MODE_LABEL[mode].badge}
                  </span>
                  <p className="mt-1 line-clamp-2 text-sm font-semibold leading-snug text-zinc-900 dark:text-white">{book.title}</p>
                  <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">{MODE_LABEL[mode].hint(book)}</p>
                </div>
              </div>
            )}
            {mode === "watch" && (
              <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">{book.title}</p>
            )}
            <div className="mt-auto space-y-2">
              {mode === "listen" && <PreviewPlayer book={book} kind="audio" compact />}
              {mode === "read" && (
                <PeekButton
                  book={book}
                  className="w-full rounded-xl bg-zinc-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  👀 Read the opening free
                </PeekButton>
              )}
              <div className="flex items-center justify-between text-sm">
                <GuestBookmarkButton book={book} className="px-3 py-1" signupHref={signupHref} />
                <span className="font-semibold text-zinc-700 dark:text-zinc-300">{priceLabel(book.price)}</span>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
