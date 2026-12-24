"use client";

import type { Book } from "@/lib/types";
import PeekButton from "./PeekButton";

/**
 * "Peek" on a book card. Sits over the cover as a sibling of the card's link (a
 * button can't live inside a link), so the parent must be positioned.
 */
export default function CardPeek({ book }: { book: Book }) {
  if (!book.has_sample || !book.has_pdf || book.is_owned) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 aspect-[3/4]">
      <PeekButton
        book={book}
        className="pointer-events-auto absolute bottom-2 left-2 rounded-full bg-black/75 px-3 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur hover:bg-black"
      >
        <span aria-hidden="true">👀</span> Peek<span className="sr-only"> inside {book.title}</span>
      </PeekButton>
    </div>
  );
}
