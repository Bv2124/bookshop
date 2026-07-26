"use client";

import { useRef } from "react";
import type { Book } from "@/lib/types";
import ShelfCard from "./ShelfCard";

/**
 * A horizontally-scrolling row of books with hover scroll-buttons —
 * the Spotify "shelf" pattern.
 */
export default function BookShelf({
  title,
  subtitle,
  books,
}: {
  title: string;
  subtitle?: string;
  books: Book[];
}) {
  const trackRef = useRef<HTMLDivElement>(null);

  function scroll(dir: 1 | -1) {
    const el = trackRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  }

  if (books.length === 0) return null;

  return (
    <section className="group/shelf relative">
      <div className="mb-3 flex items-end justify-between">
        <div>
          <h2 className="text-xl font-bold text-zinc-900 dark:text-white">{title}</h2>
          {subtitle && <p className="text-sm text-zinc-500 dark:text-zinc-400">{subtitle}</p>}
        </div>
        <div className="hidden gap-1 sm:flex">
          <button
            onClick={() => scroll(-1)}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-900/5 text-zinc-700 hover:bg-zinc-900/10 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
            aria-label="Scroll left"
          >
            ‹
          </button>
          <button
            onClick={() => scroll(1)}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-900/5 text-zinc-700 hover:bg-zinc-900/10 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
            aria-label="Scroll right"
          >
            ›
          </button>
        </div>
      </div>

      <div
        ref={trackRef}
        className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {books.map((book) => (
          <ShelfCard key={book.id} book={book} />
        ))}
      </div>
    </section>
  );
}
