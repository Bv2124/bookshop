"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { scoreMessage, TASTER_TOPICS, type TasterTopic } from "@/lib/studyQuiz";

const CONFETTI = ["#fbbf24", "#34d399", "#60a5fa", "#f472b6", "#a78bfa", "#fb7185"];
const RING_R = 42;
const RING_C = 2 * Math.PI * RING_R;

/**
 * Study corner: a free, instant taster quiz for the learning shelves. Pick a
 * topic, answer three questions with immediate feedback, then get pointed at the
 * matching books (whose own graded quizzes unlock once you own them).
 */
export default function StudyQuiz() {
  const [topic, setTopic] = useState<TasterTopic | null>(null);
  const [q, setQ] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(false);
  const [ring, setRing] = useState(false); // flips true shortly after the result shows, to animate the ring
  const nextRef = useRef<HTMLButtonElement>(null);

  const total = topic?.questions.length ?? 0;
  const question = topic?.questions[q];

  // Keyboard users land on "Next" right after answering.
  useEffect(() => {
    if (picked !== null) nextRef.current?.focus();
  }, [picked]);

  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => setRing(true), 80);
    return () => clearTimeout(id);
  }, [done]);

  function start(t: TasterTopic) {
    setTopic(t);
    setQ(0);
    setPicked(null);
    setScore(0);
    setDone(false);
    setRing(false);
  }

  function choose(i: number) {
    if (picked !== null || !question) return;
    setPicked(i);
    if (i === question.answer) setScore((s) => s + 1);
  }

  function next() {
    if (q + 1 < total) {
      setQ(q + 1);
      setPicked(null);
    } else {
      setDone(true);
    }
  }

  return (
    <section
      id="study-corner"
      aria-labelledby="study-heading"
      className="relative scroll-mt-28 overflow-hidden rounded-3xl bg-gradient-to-br from-violet-600 via-indigo-600 to-sky-600 p-6 text-white shadow-xl sm:p-10"
    >
      <div aria-hidden className="anim-blob pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-white/10 blur-2xl" />
      <div aria-hidden className="anim-blob pointer-events-none absolute -bottom-20 -left-10 h-56 w-56 rounded-full bg-fuchsia-400/20 blur-2xl [animation-delay:-6s]" />

      <div className="relative">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-wide">
              🎓 Study corner · free taster quiz
            </span>
            <h2 id="study-heading" className="mt-3 text-3xl font-extrabold leading-tight">
              Test yourself in a minute
            </h2>
            <p className="mt-1 max-w-xl text-white/85">
              Pick a topic, answer three quick questions, and see where to read next. Many of our learning books
              also come with their own graded quiz.
            </p>
          </div>
          {topic && !done && (
            <button
              type="button"
              onClick={() => setTopic(null)}
              className="rounded-full bg-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/25"
            >
              ← Change topic
            </button>
          )}
        </div>

        <div className="mt-6">
          {!topic && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {TASTER_TOPICS.map((t, i) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => start(t)}
                  className="anim-fade-up group rounded-2xl bg-white/12 p-4 text-left ring-1 ring-white/20 transition hover:-translate-y-1 hover:bg-white/20 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                  style={{ animationDelay: `${i * 80}ms` }}
                >
                  <span aria-hidden className="block text-3xl transition-transform duration-300 group-hover:scale-125 group-hover:-rotate-6 motion-reduce:transition-none">
                    {t.icon}
                  </span>
                  <span className="mt-2 block font-bold">{t.label}</span>
                  <span className="block text-sm text-white/80">{t.blurb}</span>
                  <span className="mt-3 inline-block text-xs font-semibold text-white/90">
                    {t.questions.length} questions →
                  </span>
                </button>
              ))}
            </div>
          )}

          {topic && !done && question && (
            <div key={`${topic.key}-${q}`} className="anim-fade-up rounded-2xl bg-white p-5 text-zinc-900 shadow-lg sm:p-6">
              <div className="flex items-center justify-between text-xs font-semibold text-zinc-500">
                <span>
                  <span aria-hidden>{topic.icon}</span> {topic.label} · Question {q + 1} of {total}
                </span>
                <span>Score {score}</span>
              </div>
              <div
                className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-200"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={q + (picked !== null ? 1 : 0)}
                aria-label="Quiz progress"
              >
                <div
                  className="h-full rounded-full bg-violet-600 transition-[width] duration-500 motion-reduce:transition-none"
                  style={{ width: `${((q + (picked !== null ? 1 : 0)) / total) * 100}%` }}
                />
              </div>

              <h3 className="mt-4 text-lg font-bold">{question.text}</h3>
              <div className="mt-3 grid gap-2" role="group" aria-label="Answers">
                {question.choices.map((c, i) => {
                  const answered = picked !== null;
                  const isCorrect = i === question.answer;
                  const isPicked = i === picked;
                  const state = !answered
                    ? "border-zinc-200 hover:border-violet-400 hover:bg-violet-50"
                    : isCorrect
                      ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                      : isPicked
                        ? "border-rose-500 bg-rose-50 text-rose-900"
                        : "border-zinc-200 opacity-60";
                  return (
                    <button
                      key={c}
                      type="button"
                      disabled={answered}
                      onClick={() => choose(i)}
                      className={`flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm font-medium transition-colors ${state} ${
                        answered && (isCorrect || isPicked) ? "anim-pop" : ""
                      }`}
                    >
                      <span
                        aria-hidden
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-xs font-bold text-zinc-600"
                      >
                        {answered && isCorrect ? "✓" : answered && isPicked ? "✗" : String.fromCharCode(65 + i)}
                      </span>
                      {c}
                    </button>
                  );
                })}
              </div>

              <div aria-live="polite" className="min-h-0">
                {picked !== null && (
                  <div className="anim-fade-up mt-4 rounded-xl bg-violet-50 p-4 text-sm text-violet-900">
                    <p className="font-bold">{picked === question.answer ? "Correct! 🎉" : "Not quite."}</p>
                    <p className="mt-0.5">{question.explanation}</p>
                  </div>
                )}
              </div>

              {picked !== null && (
                <div className="mt-4 text-right">
                  <button
                    ref={nextRef}
                    type="button"
                    onClick={next}
                    className="rounded-full bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white transition-transform hover:scale-105"
                  >
                    {q + 1 < total ? "Next question →" : "See my result →"}
                  </button>
                </div>
              )}
            </div>
          )}

          {topic && done && (
            <div className="anim-fade-up relative overflow-hidden rounded-2xl bg-white p-6 text-center text-zinc-900 shadow-lg sm:p-8">
              {score === total && (
                <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-0">
                  {Array.from({ length: 28 }, (_, i) => (
                    <span
                      key={i}
                      className="anim-confetti absolute top-0 block h-2.5 w-1.5 rounded-sm"
                      style={{
                        left: `${(i * 37 + 5) % 100}%`,
                        background: CONFETTI[i % CONFETTI.length],
                        animationDelay: `${(i * 67) % 900}ms`,
                      }}
                    />
                  ))}
                </div>
              )}

              <div className="relative mx-auto h-32 w-32">
                <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
                  <circle cx="50" cy="50" r={RING_R} fill="none" strokeWidth="9" className="stroke-zinc-200" />
                  <circle
                    cx="50"
                    cy="50"
                    r={RING_R}
                    fill="none"
                    strokeWidth="9"
                    strokeLinecap="round"
                    className="stroke-violet-600 transition-[stroke-dashoffset] duration-1000 ease-out motion-reduce:transition-none"
                    strokeDasharray={RING_C}
                    strokeDashoffset={ring ? RING_C * (1 - score / total) : RING_C}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-3xl font-extrabold tabular-nums">
                    {score}/{total}
                  </span>
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">correct</span>
                </div>
              </div>

              <h3 className="mt-4 text-xl font-bold">{scoreMessage(score, total)}</h3>
              <p className="mt-1 text-sm text-zinc-600">
                Keep going with our {topic.label.toLowerCase()} books. Own one and you can take its graded quiz too.
              </p>

              <div className="mt-5 flex flex-wrap justify-center gap-3">
                <Link
                  href={`/books?q=${encodeURIComponent(topic.search)}`}
                  className="rounded-full bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white transition-transform hover:scale-105"
                >
                  Find {topic.label.toLowerCase()} books →
                </Link>
                <button
                  type="button"
                  onClick={() => start(topic)}
                  className="rounded-full border border-zinc-300 px-5 py-2.5 text-sm font-semibold hover:bg-zinc-50"
                >
                  Try again
                </button>
                <button
                  type="button"
                  onClick={() => setTopic(null)}
                  className="rounded-full border border-zinc-300 px-5 py-2.5 text-sm font-semibold hover:bg-zinc-50"
                >
                  Another topic
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
