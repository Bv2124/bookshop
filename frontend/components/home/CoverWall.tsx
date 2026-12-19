import Link from "next/link";
import type { Book } from "@/lib/types";
import { isFree } from "@/lib/homeShelves";
import BookCover, { thumbOf } from "@/components/BookCover";

// Vertical offsets / float timings per tile, so the wall reads as a loose stack of
// covers rather than a rigid grid. Cycles if there are more tiles than entries.
const OFFSETS = ["mt-8", "-mt-1", "mt-14", "mt-2", "mt-10", "mt-0"];
const DURATIONS = [6.5, 8, 7, 9, 7.5, 8.5];

/**
 * The hero's right-hand side: real covers from the catalogue, floating gently,
 * each one a link. A first-time visitor sees actual books (and which are free)
 * before they scroll or sign in. Renders nothing for an empty catalogue.
 */
export default function CoverWall({ books }: { books: Book[] }) {
  const shown = books.slice(0, 6);
  if (shown.length === 0) return null;
  return (
    <div className="mx-auto grid w-[19rem] grid-cols-3 gap-3 sm:w-[25rem]">
      {shown.map((b, i) => (
        <Link
          key={b.id}
          href={`/books/${b.id}`}
          aria-label={`${b.title}${isFree(b) ? " (free)" : ""}`}
          className={`group relative ${OFFSETS[i % OFFSETS.length]}`}
        >
          <div
            className="anim-float"
            style={{
              animationDuration: `${DURATIONS[i % DURATIONS.length]}s`,
              animationDelay: `${-i * 1.3}s`,
            }}
          >
            <div className="relative overflow-hidden rounded-xl shadow-xl ring-1 ring-zinc-900/10 transition duration-300 group-hover:-translate-y-2 group-hover:scale-105 group-hover:shadow-2xl motion-reduce:transition-none dark:ring-white/10">
              <BookCover
                src={thumbOf(b)}
                title={b.title}
                className="aspect-[3/4] w-full"
                priority={i < 3}
              />
              {isFree(b) && (
                <span className="absolute left-1.5 top-1.5 rounded-full bg-amber-400 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-zinc-900 shadow">
                  Free
                </span>
              )}
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}
