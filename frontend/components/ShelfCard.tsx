"use client";

import Link from "next/link";
import type { Book } from "@/lib/types";
import { priceLabel } from "@/lib/format";
import BookCover, { thumbOf } from "./BookCover";
import RatingStars from "./RatingStars";
import CardPeek from "./sample/CardPeek";

/** A single book card for the home-page shelves (Spotify-style tile). */
export default function ShelfCard({ book, priority = false }: { book: Book; priority?: boolean }) {
  return (
    <div className="group relative w-40 shrink-0 snap-start sm:w-44">
    <Link href={`/books/${book.id}`} className="block">
      <div className="relative overflow-hidden rounded-xl shadow-lg ring-1 ring-zinc-900/10 transition-transform duration-200 group-hover:-translate-y-1 group-hover:shadow-2xl dark:ring-white/10">
        <BookCover
          src={thumbOf(book)}
          title={book.title}
          className="aspect-[3/4] w-full"
          priority={priority}
        />
        {/* Hover overlay with a play/read affordance */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
        <div className="absolute bottom-2 right-2 flex h-10 w-10 translate-y-2 items-center justify-center rounded-full bg-emerald-500 text-lg text-white opacity-0 shadow-lg transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100" aria-hidden="true">
          {book.is_owned ? "▶" : "＋"}
        </div>
        {book.is_owned ? (
          <span className="absolute left-2 top-2 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-semibold text-white">
            Owned
          </span>
        ) : (
          Number(book.price) === 0 && (
            <span className="absolute left-2 top-2 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-zinc-900 shadow">
              Free
            </span>
          )
        )}
      </div>
      <div className="mt-2 px-0.5">
        <p className="line-clamp-2 text-sm font-semibold leading-snug text-zinc-900 dark:text-white" title={book.title}>
          {book.title}
        </p>
        {book.author_name && (
          <p className="mt-0.5 truncate text-xs text-zinc-600 dark:text-zinc-300">{book.author_name}</p>
        )}
        <div className="mt-1.5 flex items-center justify-between gap-2">
          {book.average_rating == null ? (
            // Five empty stars read as "nobody likes this"; say what is true instead.
            <span className="text-[11px] text-zinc-600 dark:text-zinc-400">Not rated yet</span>
          ) : (
            <RatingStars value={book.average_rating} size="sm" />
          )}
          {!book.is_owned && Number(book.price) !== 0 && (
            <span className="shrink-0 rounded-md bg-zinc-900/5 px-1.5 py-0.5 text-xs font-bold tabular-nums text-zinc-900 dark:bg-white/10 dark:text-white">
              {priceLabel(book.price)}
            </span>
          )}
        </div>
        {/* Formats as words, not just icons: what you can do with it at a glance */}
        <ul className="mt-1.5 flex flex-wrap gap-1 text-[10px] font-semibold" aria-label="Formats">
          {book.has_pdf && (
            <li className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-amber-800 dark:text-amber-300">📖 Read</li>
          )}
          {book.has_audio && (
            <li className="rounded-full bg-indigo-500/15 px-1.5 py-0.5 text-indigo-800 dark:text-indigo-300">🎧 Listen</li>
          )}
          {book.has_video && (
            <li className="rounded-full bg-rose-500/15 px-1.5 py-0.5 text-rose-800 dark:text-rose-300">🎬 Watch</li>
          )}
        </ul>
      </div>
    </Link>
    <CardPeek book={book} />
    </div>
  );
}
