"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Document, Page, pdfjs } from "react-pdf";
import { sampleUrl } from "@/lib/api";
import { track } from "@/lib/analytics";
import { useAuth } from "@/lib/auth";
import { priceLabel } from "@/lib/format";
import type { Book } from "@/lib/types";
import BookCover, { thumbOf } from "@/components/BookCover";

// Same worker setup as PdfReader (pdf.js needs it to render at all).
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

export type SampleBook = Pick<Book, "id" | "title" | "price" | "cover_image"> &
  Partial<Pick<Book, "cover_thumb" | "is_owned">>;

const MIN_W = 260;
const MAX_W = 620;

/**
 * "Peek inside": a few pages of a book, readable by anyone with no account.
 * It opens as a modal dialog (native <dialog>: focus trap, Escape and an inert
 * background come for free) so the visitor never leaves the page they are on.
 * On the last free page it turns into the invitation to keep reading.
 */
export default function SampleReader({ book, onClose }: { book: SampleBook; onClose: () => void }) {
  const { user } = useAuth();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(1);
  const [width, setWidth] = useState(520);
  const [failed, setFailed] = useState(false);
  const reachedEnd = useRef(false);

  // Open as a modal, and stop the page behind from scrolling.
  useEffect(() => {
    const d = dialogRef.current;
    if (d && !d.open) d.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    track("sample_open", { book: book.id });
    return () => {
      document.body.style.overflow = prev;
    };
  }, [book.id]);

  // Fit the page to the dialog.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setWidth(Math.max(MIN_W, Math.min(MAX_W, Math.floor(entry.contentRect.width - 32))));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const atEnd = numPages > 0 && page === numPages;

  // Count the visitors who actually read to the end — the number that matters.
  useEffect(() => {
    if (atEnd && !reachedEnd.current) {
      reachedEnd.current = true;
      track("sample_end", { book: book.id, pages: numPages });
    }
  }, [atEnd, book.id, numPages]);

  // The invitation sits under the page, so bring it into view once the page has settled.
  useEffect(() => {
    if (!atEnd) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = window.setTimeout(
      () => ctaRef.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "nearest" }),
      450,
    );
    return () => window.clearTimeout(t);
  }, [atEnd]);

  const go = (delta: number) => {
    setPage((p) => Math.min(Math.max(1, p + delta), Math.max(numPages, 1)));
    bodyRef.current?.scrollTo({ top: 0 });
  };

  const free = Number(book.price) === 0;
  const here = `/books/${book.id}`;
  // After signing up or in, land on checkout rather than hunting for Buy again.
  // (Checkout itself sends people who already own the book to the book page.)
  const next = encodeURIComponent(`/checkout?type=book&id=${book.id}`);

  return (
    <dialog
      ref={dialogRef}
      aria-label={`Free sample of ${book.title}`}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(); // a click on the dimmed backdrop
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") go(1);
        else if (e.key === "ArrowLeft") go(-1);
      }}
      className="m-auto h-[min(92vh,920px)] w-[min(96vw,760px)] max-h-none max-w-none overflow-hidden rounded-2xl border-0 bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm dark:bg-zinc-900 dark:text-white"
    >
      <div className="anim-pop flex h-full flex-col">
        {/* Header */}
        <div className="flex items-center gap-3 border-b border-zinc-200 px-4 py-3 dark:border-white/10">
          <div className="h-12 w-9 shrink-0 overflow-hidden rounded shadow ring-1 ring-black/10">
            <BookCover src={thumbOf(book)} title={book.title} className="h-full w-full" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold">{book.title}</p>
            <p className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                Free sample
              </span>
              {numPages > 0 && (
                <span aria-live="polite">
                  Page {page} of {numPages}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sample"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-900/5 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            ✕
          </button>
        </div>

        {/* Progress through the free pages */}
        <div className="h-1 bg-zinc-200 dark:bg-white/10" role="presentation">
          <div
            className="h-full bg-violet-600 transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: numPages ? `${(page / numPages) * 100}%` : "0%" }}
          />
        </div>

        {/* Page + (on the last page) the invitation */}
        <div ref={bodyRef} className="flex-1 overflow-auto bg-zinc-100 p-4 dark:bg-zinc-950">
          {failed ? (
            <div className="py-16 text-center">
              <p className="font-semibold">This book has no free sample yet.</p>
              <Link href={here} onClick={onClose} className="mt-3 inline-block text-sm font-semibold text-violet-700 hover:underline dark:text-emerald-300">
                See the book →
              </Link>
            </div>
          ) : (
            <Document
              file={sampleUrl(book.id)}
              onLoadSuccess={({ numPages: n }) => setNumPages(n)}
              onLoadError={() => setFailed(true)}
              loading={<div className="mx-auto h-[28rem] w-full max-w-md animate-pulse rounded-lg bg-zinc-200 dark:bg-white/10" />}
              error={null}
            >
              {numPages > 0 && (
                // key remounts the wrapper so every page turn replays the entrance
                <div key={page} className="anim-fade-up flex justify-center">
                  <Page
                    pageNumber={page}
                    width={width}
                    renderTextLayer={false}
                    renderAnnotationLayer={false}
                    className="overflow-hidden rounded-md shadow-lg"
                  />
                </div>
              )}
            </Document>
          )}

          {atEnd && !failed && (
            <div ref={ctaRef} className="anim-pop mx-auto mt-5 max-w-md rounded-2xl bg-gradient-to-br from-violet-600 via-indigo-600 to-sky-600 p-5 text-center text-white shadow-xl">
              <p className="text-lg font-extrabold">Enjoyed these {numPages} pages?</p>
              {user ? (
                book.is_owned ? (
                  <>
                    <p className="mt-1 text-sm text-white/85">You own this book — pick up right where the sample ends.</p>
                    <Link
                      href={`/read/${book.id}`}
                      onClick={() => track("sample_cta", { book: book.id, kind: "open" })}
                      className="mt-4 inline-block rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-zinc-900 transition-transform hover:scale-105"
                    >
                      Open the full book →
                    </Link>
                  </>
                ) : (
                  <>
                    <p className="mt-1 text-sm text-white/85">
                      {free ? "It costs nothing — add it to your library in one click." : "Get the full book and keep it forever."}
                    </p>
                    <Link
                      href={`/checkout?type=book&id=${book.id}`}
                      onClick={() => track("sample_cta", { book: book.id, kind: "get" })}
                      className="mt-4 inline-block rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-zinc-900 transition-transform hover:scale-105"
                    >
                      {free ? "Get it free →" : `Get the full book · ${priceLabel(book.price)} →`}
                    </Link>
                  </>
                )
              ) : (
                <>
                  <p className="mt-1 text-sm text-white/85">
                    {free
                      ? "It's free — create an account and it's yours."
                      : `Create a free account to keep reading — the full book is ${priceLabel(book.price)}.`}
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <Link
                      href={`/register?next=${next}`}
                      onClick={() => track("sample_cta", { book: book.id, kind: "register" })}
                      className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-zinc-900 transition-transform hover:scale-105"
                    >
                      Create free account
                    </Link>
                    <Link
                      href={`/login?next=${next}`}
                      onClick={() => track("sample_cta", { book: book.id, kind: "login" })}
                      className="rounded-full border border-white/40 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
                    >
                      Log in
                    </Link>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Page controls */}
        {!failed && numPages > 1 && (
          <div className="flex items-center justify-between gap-3 border-t border-zinc-200 px-4 py-3 dark:border-white/10">
            <button
              type="button"
              onClick={() => go(-1)}
              disabled={page <= 1}
              className="inline-flex min-h-11 items-center rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold hover:bg-zinc-50 disabled:opacity-40 dark:border-white/20 dark:hover:bg-white/10"
            >
              ← Previous
            </button>
            <span className="flex items-center gap-1.5" aria-hidden>
              {Array.from({ length: numPages }, (_, i) => (
                <span
                  key={i}
                  className={`h-2 rounded-full transition-all duration-300 motion-reduce:transition-none ${
                    i + 1 === page ? "w-5 bg-violet-600" : "w-2 bg-zinc-300 dark:bg-white/20"
                  }`}
                />
              ))}
            </span>
            <button
              type="button"
              onClick={() => go(1)}
              disabled={atEnd}
              className="inline-flex min-h-11 items-center rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:scale-105 disabled:opacity-40 disabled:hover:scale-100 dark:bg-white dark:text-zinc-900"
            >
              Next →
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
