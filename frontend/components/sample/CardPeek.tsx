"use client";

import type { Book } from "@/lib/types";
import { Icon, UI_ICON } from "../FormatIcon";
import PeekButton from "./PeekButton";

/**
 * "Peek" on a book card. Sits over the cover as a sibling of the card's link (a
 * button can't live inside a link), so the parent must be positioned. It sits in
 * the top-left corner (the author name is printed along the bottom of most covers)
 * and is 40px so it is easy to hit. On narrow phone cards it is a round icon-only
 * button, so it doesn't hide the title printed at the top of the cover.
 */
export default function CardPeek({ book }: { book: Book }) {
  if (!book.has_sample || !book.has_pdf || book.is_owned) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 aspect-[3/4]">
      <PeekButton
        book={book}
        className="pointer-events-auto absolute left-2 top-2 inline-flex size-10 items-center justify-center gap-1.5 rounded-full bg-black/60 text-xs font-semibold text-white shadow-lg backdrop-blur hover:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:size-auto sm:min-h-10 sm:bg-black/75 sm:px-3"
      >
        <Icon d={UI_ICON.eye} className="h-4 w-4" />
        <span className="hidden sm:inline">Peek</span>
        <span className="sr-only"> inside {book.title}</span>
      </PeekButton>
    </div>
  );
}
