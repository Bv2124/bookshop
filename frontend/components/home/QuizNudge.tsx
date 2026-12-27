"use client";

import { MATCH_QUIZ_ID, openMatchQuiz } from "@/lib/bookMatch";

/**
 * Slim end-of-page banner for people who scrolled past the quiz: one tap takes
 * them back up to it.
 */
export default function QuizNudge() {
  return (
    <aside className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-fuchsia-600 via-violet-600 to-indigo-600 p-5 text-white shadow-lg sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-6">
      <div aria-hidden className="anim-blob pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
      <div className="relative">
        <p className="text-lg font-bold">Still scrolling? Let us pick for you.</p>
        <p className="text-sm text-white/85">Four questions, 30 seconds, three picks you can preview instantly.</p>
      </div>
      <a
        href={`#${MATCH_QUIZ_ID}`}
        onClick={(e) => {
          e.preventDefault();
          openMatchQuiz();
        }}
        className="relative mt-4 inline-block shrink-0 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-zinc-900 transition-transform hover:scale-105 sm:mt-0"
      >
        🎯 Take the 30-sec quiz
      </a>
    </aside>
  );
}
