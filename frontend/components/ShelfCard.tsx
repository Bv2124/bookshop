"use client";

import type { Book } from "@/lib/types";
import BookCard from "./BookCard";

/** A book tile for the horizontal home-page shelves: the shared BookCard at the
 *  fixed shelf width, so shelves match the store grid exactly. */
export default function ShelfCard({ book, priority = false }: { book: Book; priority?: boolean }) {
  return <BookCard book={book} priority={priority} width="shelf" />;
}
