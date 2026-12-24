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
        <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">{book.title}</p>
        <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{book.author_name}</p>
        <div className="mt-1 flex items-center justify-between">
          {book.average_rating == null ? (
            // Five empty stars read as "nobody likes this"; say what is true instead.
            <span className="text-[11px] text-zinc-600 dark:text-zinc-400">Not rated yet</span>
          ) : (
            <RatingStars value={book.average_rating} size="sm" />
          )}
          <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300">{priceLabel(book.price)}</span>
        </div>
        <div className="mt-0.5 flex gap-1 text-xs">
          {book.has_pdf && <span title="PDF" role="img" aria-label="PDF">📖</span>}
          {book.has_audio && <span title="Audiobook" role="img" aria-label="Audiobook">🎧</span>}
          {book.has_video && <span title="Video" role="img" aria-label="Video">🎬</span>}
        </div>
      </div>
    </Link>
    <CardPeek book={book} />
    </div>
  );
}
