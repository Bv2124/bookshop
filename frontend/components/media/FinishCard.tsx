"use client";

import Link from "next/link";
import type { Book } from "@/lib/types";
import type { Medium } from "@/lib/resume";
import { track } from "@/lib/analytics";
import BookCover from "../BookCover";
import { btnCta } from "../ui";

const CONFETTI = ["#f43f5e", "#f59e0b", "#10b981", "#3b82f6", "#a855f7", "#ec4899"];

/**
 * End-of-book card for the PDF reader and the audio and video players: a small
 * celebration, ONE primary next step (quiz → certificate, else a rating) and one
 * "up next" book; other formats sit under a disclosure so the choice stays easy.
 */
export default function FinishCard({
  book,
  finished,
  onReplay,
  onClose,
}: {
  book: Book;
  finished: Medium;
  onReplay: () => void;
  onClose: () => void;
}) {
  const verb = finished === "listen" ? "listening to" : finished === "watch" ? "watching" : "reading";
  // One primary action (Hick): the quiz and its certificate when there is one,
  // else a rating. Everything else waits under "More ways to continue".
  const primary = book.has_quiz
    ? { href: `/books/${book.id}/quiz`, label: "Take the quiz · earn your certificate" }
    : { href: `/books/${book.id}#reviews`, label: "Rate this book" };
  const more: { href: string; label: string }[] = [];
  if (book.has_pdf && finished !== "read") more.push({ href: `/read/${book.id}`, label: "Read the book" });
  if (book.has_audio && finished !== "listen") more.push({ href: `/listen/${book.id}`, label: "Listen to the audiobook" });
  if (book.has_video && finished !== "watch") more.push({ href: `/watch/${book.id}`, label: "Watch the video" });
  if (book.has_quiz) more.push({ href: `/books/${book.id}#reviews`, label: "Rate this book" });
  // A real next book, so finishing one leads straight into another.
  const upNext = (book.related_books ?? []).slice(0, 1);

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center overflow-hidden bg-black/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="false" aria-labelledby="finish-title">
      {Array.from({ length: 30 }, (_, i) => (
        <span
          key={i}
          className="anim-confetti absolute top-0 h-2.5 w-1.5 rounded-sm"
          style={{ left: `${(i * 37) % 100}%`, backgroundColor: CONFETTI[i % CONFETTI.length], animationDelay: `${(i % 7) * 0.12}s` }}
          aria-hidden="true"
        />
      ))}
      <div className="anim-pop relative max-h-full w-full max-w-sm overflow-y-auto rounded-3xl bg-white p-6 text-center shadow-2xl dark:bg-zinc-900">
        <div className="text-4xl" aria-hidden="true">🎉</div>
        <h2 id="finish-title" className="mt-2 text-lg font-bold text-zinc-900 dark:text-zinc-100">
          You finished {verb} {book.title}
        </h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          {book.has_quiz ? "Pass the quiz to get a certificate you can share." : "Nicely done. What did you think?"}
        </p>
        <Link
          href={primary.href}
          className={`${btnCta} anim-fade-up mt-5 w-full`}
          style={{ animationDelay: "150ms" }}
        >
          {primary.label}
        </Link>
        {upNext.length > 0 && (
          <div className="anim-fade-up mt-5 border-t border-zinc-200 pt-4 text-left dark:border-zinc-800" style={{ animationDelay: "400ms" }}>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-400">Up next</p>
            <div className="mt-2 space-y-2">
              {upNext.map((r) => (
                <Link
                  key={r.id}
                  href={`/books/${r.id}`}
                  onClick={() => track("up_next_click", { book: book.id, next: r.id, from: finished })}
                  className="group flex items-center gap-3 rounded-xl p-1.5 transition hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <BookCover src={r.cover_image} title={r.title} className="h-14 w-10 shrink-0 rounded-md shadow" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">{r.title}</span>
                    <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">{r.author_name}</span>
                  </span>
                  <span className="text-zinc-400 transition-transform group-hover:translate-x-0.5" aria-hidden="true">→</span>
                </Link>
              ))}
            </div>
          </div>
        )}
        {more.length > 0 && (
          <details className="group mt-4 text-left">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-xl px-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800 [&::-webkit-details-marker]:hidden">
              More ways to continue
              <span className="transition-transform group-open:rotate-180" aria-hidden="true">▾</span>
            </summary>
            <div className="mt-1 flex flex-col gap-1">
              {more.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  className="flex min-h-11 items-center rounded-xl px-3 text-sm text-zinc-800 hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  {n.label}
                </Link>
              ))}
            </div>
          </details>
        )}
        <div className="mt-4 flex justify-center gap-4 text-sm">
          <button onClick={onReplay} className="min-h-11 px-2 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white">
            ↺ Start again
          </button>
          <button onClick={onClose} className="min-h-11 px-2 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
