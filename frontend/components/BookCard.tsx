"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Book } from "@/lib/types";
import { priceLabel } from "@/lib/format";
import { mediaOf } from "@/lib/resume";
import BookCover, { thumbOf } from "./BookCover";
import RatingStars from "./RatingStars";
import CardPeek from "./sample/CardPeek";
import WishlistButton from "./WishlistButton";
import { FormatIcon, FORMAT_VERB } from "./FormatIcon";
import { Badge, card, muted } from "./ui";

/**
 * The one book card for every surface (store grid, home shelves, collection and
 * publisher pages), so a book always looks the same: cover, title, author, rating
 * ("Not rated yet" when nobody has rated it), formats as icons + verbs, and one
 * price line (Free / ₹199 / Owned / Unavailable).
 *
 * The Peek pill (top-left) and the wishlist heart (top-right) are siblings of the
 * link, not inside it: a button can't live inside a link.
 */
export default function BookCard({
  book,
  priority = false,
  width = "fluid",
  coverBadge,
  footer,
  priceOverride,
  headingLevel = "h3",
  className = "",
}: {
  book: Book;
  /** Above-the-fold cover: load eagerly. */
  priority?: boolean;
  /** `fluid` fills its grid cell; `shelf` is the fixed tile of a horizontal row. */
  width?: "fluid" | "shelf";
  /** Small marker drawn on the cover's bottom-left corner (e.g. a reading-order number). */
  coverBadge?: ReactNode;
  /** Extra content under the card, outside the link (e.g. a "Read" button). */
  footer?: ReactNode;
  /** Replaces the price line (e.g. "Included" inside an owned collection). */
  priceOverride?: ReactNode;
  headingLevel?: "h2" | "h3";
  className?: string;
}) {
  const Heading = headingLevel;
  const media = mediaOf(book);
  const free = Number(book.price) === 0;
  const size = width === "shelf" ? "w-40 shrink-0 snap-start sm:w-44" : "w-full";

  return (
    <div className={`group relative flex flex-col ${size} ${className}`}>
      <Link
        href={`/books/${book.id}`}
        className={`${card} flex flex-1 flex-col overflow-hidden transition duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500`}
      >
        <div className="relative">
          <BookCover src={thumbOf(book)} title={book.title} className="aspect-[3/4] w-full" priority={priority} />
          {coverBadge && <div className="absolute bottom-2 left-2">{coverBadge}</div>}
        </div>
        <div className="flex flex-1 flex-col p-3">
          <Heading className="line-clamp-2 text-sm font-semibold leading-snug text-zinc-900 dark:text-zinc-100" title={book.title}>
            {book.title}
          </Heading>
          {book.author_name && <p className={`mt-0.5 truncate text-xs ${muted}`}>{book.author_name}</p>}
          <div className="mt-1.5 flex min-h-5 items-center gap-1">
            <RatingStars value={book.average_rating} size="sm" />
            {book.average_rating != null && (book.review_count ?? 0) > 0 && (
              <span className={`text-xs ${muted}`}>({book.review_count})</span>
            )}
          </div>
          {media.length > 0 && (
            <ul className={`mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] font-medium ${muted}`} aria-label="Formats">
              {media.map((m) => (
                <li key={m} className="inline-flex items-center gap-0.5">
                  <FormatIcon medium={m} className="h-3.5 w-3.5" />
                  {FORMAT_VERB[m]}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-auto flex items-center justify-between gap-2 pt-2">
            {priceOverride ?? (book.is_owned ? (
              <Badge tone="violet">Owned</Badge>
            ) : !book.in_stock ? (
              <Badge>Unavailable</Badge>
            ) : (
              <span
                className={`text-sm font-bold tabular-nums ${
                  free ? "text-emerald-700 dark:text-emerald-400" : "text-zinc-900 dark:text-zinc-100"
                }`}
              >
                {priceLabel(book.price)}
              </span>
            ))}
          </div>
        </div>
      </Link>
      <CardPeek book={book} />
      {!book.is_owned && (
        <div className="absolute right-2 top-2">
          <WishlistButton book={book} variant="overlay" />
        </div>
      )}
      {footer}
    </div>
  );
}
