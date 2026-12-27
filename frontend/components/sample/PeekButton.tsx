"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useAuth } from "@/lib/auth";
import { recordPreview } from "@/lib/guestShelf";
import type { SampleBook } from "./SampleReader";

// pdf.js is heavy and only needed once someone asks to peek, so it is its own chunk.
const loadReader = () => import("./SampleReader");
const SampleReader = dynamic(loadReader, { ssr: false });

/**
 * A button that opens a book's free sample in place. Hovering or focusing it
 * starts downloading the reader, so by the time the click lands it is ready.
 */
export default function PeekButton({
  book,
  className,
  children,
}: {
  book: SampleBook;
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  return (
    <>
      <button
        type="button"
        className={className}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
          // Guests get a "Continue" row on the home page for what they sampled.
          if (!user) recordPreview(book, "read");
        }}
        onPointerEnter={() => void loadReader()}
        onFocus={() => void loadReader()}
      >
        {children}
      </button>
      {open && <SampleReader book={book} onClose={() => setOpen(false)} />}
    </>
  );
}
