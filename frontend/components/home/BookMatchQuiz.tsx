"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { listBooks, paths } from "@/lib/api";
import { track } from "@/lib/analytics";
import { useAuth } from "@/lib/auth";
import { useApiData } from "@/lib/useApiData";
import { useHashTarget } from "@/lib/useHashTarget";
import { priceLabel } from "@/lib/format";
import { hasPreview } from "@/lib/previews";
import { toast } from "@/lib/toast";
import {
  archetypeFor,
  clearProfile,
  FORMAT_META,
  loadProfile,
  MATCH_QUIZ_ID,
  OPEN_MATCH_QUIZ,
  QUIZ_STEPS,
  recommend,
  saveProfile,
  shareText,
  type Answers,
  type MatchPick,
} from "@/lib/bookMatch";
import type { Book } from "@/lib/types";
import BookCover, { thumbOf } from "@/components/BookCover";
import PreviewPlayer from "@/components/media/PreviewPlayer";
import PeekButton from "@/components/sample/PeekButton";
import GuestBookmarkButton from "@/components/home/GuestBookmarkButton";
import { Skeleton } from "@/components/ui";

// The whole catalogue in one page (the API caps page_size at 50), best rated first.
const POOL = { ordering: "-avg_rating", page_size: 50 } as const;

/**
 * "Find your next obsession in 30 seconds": four quick, playful questions with no
 * account needed, then a Brain Profile (archetype) and three picks from the real
 * catalogue, one per format, with a free preview right on the headline pick. The
 * answers are kept in localStorage, so a returning guest (or one who just signed
 * up in this browser) lands straight on their result.
 */
export default function BookMatchQuiz({ books, signupBase = "/register" }: { books: Book[]; signupBase?: string }) {
  const { user } = useAuth();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Partial<Answers>>({});
  const [answers, setAnswers] = useState<Answers | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [canShare, setCanShare] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const moved = useRef(false); // focus follows the quiz only after the visitor acts
  const started = useRef(false);

  // A saved Brain Profile (this browser) skips straight to the result.
  useEffect(() => {
    const saved = loadProfile();
    // Reading localStorage can only happen after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved) setAnswers(saved.answers);
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);

  // The hero's "Take the quiz" button.
  useEffect(() => {
    function open() {
      rootRef.current?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "start",
      });
      moved.current = true;
      setTimeout(() => headingRef.current?.focus({ preventScroll: true }), 400);
    }
    window.addEventListener(OPEN_MATCH_QUIZ, open);
    return () => window.removeEventListener(OPEN_MATCH_QUIZ, open);
  }, []);

  // Arriving from the navbar link on another page (/#book-match).
  useHashTarget(MATCH_QUIZ_ID, rootRef);

  useEffect(() => {
    if (moved.current) headingRef.current?.focus({ preventScroll: true });
  }, [step, answers]);

  // The catalogue is fetched once someone starts answering (or has a saved result).
  const wantPool = answers !== null || step > 0 || Object.keys(draft).length > 0;
  const pool = useApiData(wantPool ? paths.books(POOL) : null, () => listBooks(POOL));
  const catalogue = useMemo(() => [...(pool.data?.results ?? []), ...books], [pool.data, books]);
  const picks = useMemo(() => (answers ? recommend(catalogue, answers) : []), [answers, catalogue]);
  const arch = answers ? archetypeFor(answers) : null;
  const primary = picks.find((p) => p.primary) ?? picks[0] ?? null;

  function choose(value: string) {
    const current = QUIZ_STEPS[step];
    if (chosen) return;
    if (!started.current) {
      started.current = true;
      track("match_quiz_start");
    }
    moved.current = true;
    setChosen(value);
    const next = { ...draft, [current.key]: value } as Partial<Answers>;
    // A short beat so the pick visibly lands before the next question slides in.
    setTimeout(() => {
      setChosen(null);
      setDraft(next);
      if (step + 1 < QUIZ_STEPS.length) {
        setStep(step + 1);
      } else {
        const done = next as Answers;
        saveProfile(done);
        setAnswers(done);
        track("match_quiz_complete", { archetype: archetypeFor(done).key, hook: done.hook, sense: done.sense });
        if (!user) {
          toast("Brain Profile saved in this browser. Create a free account to keep it everywhere.", {
            action: { label: "Create free account", href: signupBase },
          });
        }
      }
    }, 260);
  }

  function back() {
    if (step > 0) setStep(step - 1);
  }

  function retake() {
    clearProfile();
    moved.current = true;
    setAnswers(null);
    setDraft({});
    setStep(0);
  }

  async function share() {
    if (!arch) return;
    const url = `${window.location.origin}/#${MATCH_QUIZ_ID}`;
    const text = shareText(arch, picks, url);
    track("match_quiz_share", { archetype: arch.key, method: canShare ? "native" : "copy" });
    if (canShare) {
      try {
        await navigator.share({ title: `I'm ${arch.title}`, text });
        return;
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return; // they closed the sheet
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      toast("Result copied. Paste it anywhere to share.", { duration: 3000 });
    } catch {
      toast("Couldn't copy automatically. Select the result text to share it.", { duration: 4000 });
    }
  }

  const ctaHref = primary
    ? `${signupBase}?next=${encodeURIComponent(`/books/${primary.book.id}`)}`
    : signupBase;
  const loginHref = primary ? `/login?next=${encodeURIComponent(`/books/${primary.book.id}`)}` : "/login";

  return (
    <section
      ref={rootRef}
      id={MATCH_QUIZ_ID}
      aria-labelledby="match-heading"
      className="relative scroll-mt-24 overflow-hidden rounded-3xl bg-gradient-to-br from-violet-700 via-indigo-700 to-sky-700 p-5 text-white shadow-xl sm:p-10"
    >
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-fuchsia-400/20 blur-2xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-20 -left-10 h-56 w-56 rounded-full bg-sky-300/20 blur-2xl" />

      <div className="relative">
        <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-wide">
          🧠 Book match · no sign-up
        </span>
        <h2 id="match-heading" className="mt-3 text-2xl font-extrabold leading-tight sm:text-3xl">
          {answers ? "Your Brain Profile is in" : "Find your next obsession in 30 seconds"}
        </h2>
        {!answers && (
          <p className="mt-1 max-w-xl text-white/85">
            Four questions. No right answers. We&apos;ll match you with something to read, hear and watch tonight.
          </p>
        )}

        <div className="mt-6">
          {!answers ? (
            <QuestionCard
              step={step}
              chosen={chosen ?? (draft[QUIZ_STEPS[step].key] as string | undefined) ?? null}
              onChoose={choose}
              onBack={back}
              headingRef={headingRef}
            />
          ) : (
            arch && (
              <div className="space-y-5">
                {/* Archetype badge */}
                <div
                  className={`anim-pop relative overflow-hidden rounded-2xl bg-gradient-to-br ${arch.gradient} p-5 shadow-lg ring-1 ring-white/20 sm:p-6`}
                >
                  <div className="flex flex-wrap items-center gap-4">
                    <span aria-hidden className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-4xl ring-1 ring-white/25">
                      {arch.emoji}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold uppercase tracking-widest text-white/75">You are</p>
                      <h3 ref={headingRef} tabIndex={-1} className="text-2xl font-extrabold outline-none sm:text-3xl">
                        {arch.title}
                      </h3>
                      <p className="mt-1 text-white/90">{arch.line}</p>
                    </div>
                  </div>
                </div>

                {/* Picks */}
                {pool.loading && picks.length === 0 ? (
                  <div className="grid gap-4 md:grid-cols-3">
                    <Skeleton className="h-64 rounded-2xl bg-white/20" />
                    <Skeleton className="h-64 rounded-2xl bg-white/20" />
                    <Skeleton className="h-64 rounded-2xl bg-white/20" />
                  </div>
                ) : picks.length === 0 ? (
                  <p className="rounded-2xl bg-white/10 p-5 text-white/90">
                    We couldn&apos;t load the shelves just now.{" "}
                    <button type="button" onClick={pool.reload} className="font-semibold underline">
                      Try again
                    </button>
                  </p>
                ) : (
                  <ul className="grid gap-4 md:grid-cols-3">
                    {picks.map((p) => (
                      <PickCard key={p.book.id} pick={p} guest={!user} signupHref={ctaHref} />
                    ))}
                  </ul>
                )}

                {/* Conversion + share */}
                <div className="flex flex-col gap-4 rounded-2xl bg-white/10 p-5 ring-1 ring-white/15 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    {user ? (
                      <>
                        <p className="font-bold">Your Brain Profile is saved on this device.</p>
                        <p className="text-sm text-white/80">Your top pick is one tap away.</p>
                      </>
                    ) : (
                      <>
                        <p className="font-bold">Save your Brain Profile &amp; unlock your first pick</p>
                        <p className="text-sm text-white/80">
                          {primary && Number(primary.book.price) === 0
                            ? "Your top match is free: claim it with a free account."
                            : "Free account, no card needed. Your matches and previews come with you."}
                        </p>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {user ? (
                      primary && (
                        <Link
                          href={`/books/${primary.book.id}`}
                          className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-zinc-900 transition-transform hover:scale-105"
                        >
                          Open my top pick →
                        </Link>
                      )
                    ) : (
                      <>
                        <Link
                          href={ctaHref}
                          onClick={() => track("match_quiz_cta", { archetype: arch.key })}
                          className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-zinc-900 transition-transform hover:scale-105"
                        >
                          Create free account →
                        </Link>
                        <Link href={loginHref} className="px-2 py-2.5 text-sm font-semibold text-white/90 underline-offset-4 hover:underline">
                          Log in
                        </Link>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={share}
                    className="rounded-full bg-white/15 px-4 py-2 text-sm font-semibold ring-1 ring-white/25 hover:bg-white/25"
                  >
                    <span aria-hidden>🔗</span> {canShare ? "Share my result" : "Copy my result"}
                  </button>
                  <button
                    type="button"
                    onClick={retake}
                    className="rounded-full px-4 py-2 text-sm font-semibold text-white/85 hover:bg-white/10"
                  >
                    ↺ Retake the quiz
                  </button>
                </div>
              </div>
            )
          )}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- question -- */

function QuestionCard({
  step,
  chosen,
  onChoose,
  onBack,
  headingRef,
}: {
  step: number;
  chosen: string | null;
  onChoose: (value: string) => void;
  onBack: () => void;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const s = QUIZ_STEPS[step];
  const total = QUIZ_STEPS.length;
  return (
    <div key={step} className="anim-fade-up rounded-2xl bg-white p-5 text-zinc-900 shadow-lg sm:p-6">
      <div className="flex items-center justify-between gap-3 text-xs font-semibold text-zinc-500">
        <span>
          Step {step + 1} of {total} · <span className="text-violet-700">{s.kicker}</span>
        </span>
        {step > 0 && (
          <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center rounded-full px-3 hover:bg-zinc-100 sm:min-h-8">
            ← Back
          </button>
        )}
      </div>
      <div
        className="mt-2 grid grid-cols-4 gap-1.5"
        role="progressbar"
        aria-label="Quiz progress"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={step + 1}
        aria-valuetext={`Step ${step + 1} of ${total}`}
      >
        {QUIZ_STEPS.map((q, i) => (
          <span
            key={q.key}
            className={`h-1.5 rounded-full transition-colors duration-300 ${i <= step ? "bg-violet-600" : "bg-zinc-200"}`}
          />
        ))}
      </div>

      <h3 ref={headingRef} tabIndex={-1} className="mt-4 text-xl font-bold outline-none sm:text-2xl">
        {s.question}
      </h3>
      <div
        role="radiogroup"
        aria-label={s.question}
        className={`mt-4 grid gap-2 ${s.options.length === 4 ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}
      >
        {s.options.map((o, i) => {
          const on = chosen === o.key;
          return (
            <button
              key={o.key}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChoose(o.key)}
              style={{ animationDelay: `${i * 60}ms` }}
              className={`anim-fade-up group flex items-center gap-3 rounded-xl border-2 px-4 py-3.5 text-left font-semibold transition-all ${
                on
                  ? "anim-pop border-violet-600 bg-violet-50 text-violet-900"
                  : "border-zinc-200 hover:-translate-y-0.5 hover:border-violet-400 hover:bg-violet-50 motion-reduce:hover:translate-y-0"
              }`}
            >
              <span
                aria-hidden
                className="text-2xl transition-transform duration-300 group-hover:scale-125 group-hover:-rotate-6 motion-reduce:transition-none"
              >
                {o.emoji}
              </span>
              <span>{o.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- pick -- */

function PickCard({ pick, guest, signupHref }: { pick: MatchPick; guest: boolean; signupHref: string }) {
  const { book, format, primary } = pick;
  const meta = FORMAT_META[format];
  const audio = format === "audiobook" && hasPreview(book, "audio");
  const video = format === "video" && hasPreview(book, "video");
  const peek = book.has_sample && book.has_pdf;
  const endSlot = (
    <Link href={`/books/${book.id}`} className="text-sm font-semibold text-violet-700 underline-offset-4 hover:underline">
      Liked that? Get the full {meta.label.toLowerCase()} →
    </Link>
  );

  return (
    <li
      className={`anim-fade-up flex flex-col overflow-hidden rounded-2xl bg-white text-zinc-900 shadow-lg ${
        primary ? "ring-4 ring-amber-300 md:-translate-y-1" : "ring-1 ring-white/20"
      }`}
    >
      <div className="flex items-center justify-between gap-2 px-4 pt-3 text-xs font-bold uppercase tracking-wide">
        <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-700">
          <span aria-hidden>{meta.icon}</span> {meta.label}
        </span>
        {primary && <span className="rounded-full bg-amber-300 px-2 py-0.5 text-zinc-900">★ Top match</span>}
      </div>

      <div className="flex gap-3 p-4">
        <Link href={`/books/${book.id}`} className="shrink-0" aria-label={`Open ${book.title}`}>
          <BookCover src={thumbOf(book)} title={book.title} className="h-28 w-20 rounded-md shadow ring-1 ring-black/10" />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <Link href={`/books/${book.id}`} className="line-clamp-2 font-bold leading-snug hover:underline">
            {book.title}
          </Link>
          {book.author_name && <p className="truncate text-sm text-zinc-600">{book.author_name}</p>}
          <p className="mt-auto pt-2 text-sm font-semibold">
            {Number(book.price) === 0 ? (
              <span className="rounded-full bg-amber-300 px-2 py-0.5 text-xs font-bold uppercase text-zinc-900">Free</span>
            ) : (
              priceLabel(book.price)
            )}
          </p>
          {!pick.onTopic && <p className="mt-1 text-[11px] text-zinc-500">A wildcard pick for your mood</p>}
        </div>
      </div>

      <div className="mt-auto space-y-2 px-4 pb-4">
        {audio ? (
          <PreviewPlayer book={book} kind="audio" endSlot={primary ? endSlot : undefined} />
        ) : video ? (
          <PreviewPlayer book={book} kind="video" endSlot={primary ? endSlot : undefined} />
        ) : peek ? (
          <PeekButton
            book={book}
            className={`w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
              primary ? "bg-violet-600 text-white hover:bg-violet-700" : "bg-zinc-100 text-zinc-900 hover:bg-zinc-200"
            }`}
          >
            👀 Read the first pages free
          </PeekButton>
        ) : (
          <Link
            href={`/books/${book.id}`}
            className="block w-full rounded-xl bg-zinc-100 px-4 py-2.5 text-center text-sm font-semibold hover:bg-zinc-200"
          >
            {meta.verb} it →
          </Link>
        )}
        {guest && (
          <div className="flex items-center justify-between gap-2">
            <GuestBookmarkButton book={book} className="px-3 py-1.5" signupHref={signupHref} />
            <Link href={`/books/${book.id}`} className="text-sm font-semibold text-zinc-600 hover:text-zinc-900">
              Details →
            </Link>
          </div>
        )}
      </div>
    </li>
  );
}
