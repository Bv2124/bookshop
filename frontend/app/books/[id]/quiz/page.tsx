"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ApiError, getBook, getQuiz, isNotFound, submitQuiz, updateMe } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { friendlyError, serverMessage } from "@/lib/errors";
import { track } from "@/lib/analytics";
import type { Book, Quiz, QuizResult } from "@/lib/types";
import Container from "@/components/Container";
import ProtectedRoute from "@/components/ProtectedRoute";
import BookShelf from "@/components/BookShelf";
import FurtherLinks from "@/components/FurtherLinks";
import ShelfCard from "@/components/ShelfCard";
import Reveal from "@/components/Reveal";
import Confetti from "@/components/Confetti";
import {
  Alert,
  Badge,
  btnCta,
  btnPrimary,
  btnSecondary,
  card,
  input,
  muted,
  PageLoader,
} from "@/components/ui";

/** In-progress answers survive a refresh (sessionStorage, per book). */
const answersKey = (bookId: number) => `vaasi_quiz_answers_${bookId}`;

function loadAnswers(bookId: number): Record<number, number> {
  try {
    const raw = window.sessionStorage.getItem(answersKey(bookId));
    const parsed = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const out: Record<number, number> = {};
    for (const [k, v] of Object.entries(parsed)) if (typeof v === "number") out[Number(k)] = v;
    return out;
  } catch {
    return {};
  }
}

function saveAnswers(bookId: number, answers: Record<number, number>) {
  try {
    if (Object.keys(answers).length === 0) window.sessionStorage.removeItem(answersKey(bookId));
    else window.sessionStorage.setItem(answersKey(bookId), JSON.stringify(answers));
  } catch {
    /* private mode / storage full: answers just won't survive a refresh */
  }
}

/** Correct answers needed to reach the pass mark. */
function neededToPass(total: number, passPercent: number): number {
  return Math.ceil((passPercent / 100) * total - 1e-9);
}

export default function QuizPage() {
  return (
    <ProtectedRoute>
      <QuizContent />
    </ProtectedRoute>
  );
}

function QuizContent() {
  const params = useParams<{ id: string }>();
  const bookId = Number(params.id);

  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [book, setBook] = useState<Book | null>(null);
  const validId = Number.isFinite(bookId);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [noQuiz, setNoQuiz] = useState(false);

  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const resultsRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!Number.isFinite(bookId)) return;
    // The book detail supplies the title and "keep learning" content; the page
    // still works if it fails, so its error is swallowed.
    getBook(bookId).then(setBook).catch(() => {});
    getQuiz(bookId)
      .then((q) => {
        setQuiz(q);
        // Restore answers from an interrupted attempt (only for questions that
        // still exist with that choice).
        const saved = loadAnswers(bookId);
        const valid: Record<number, number> = {};
        for (const question of q.questions) {
          const cid = saved[question.id];
          if (cid != null && question.choices.some((c) => c.id === cid)) valid[question.id] = cid;
        }
        if (Object.keys(valid).length) setAnswers(valid);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 403) setForbidden(true);
        else if (isNotFound(err)) setNoQuiz(true);
        else setError(friendlyError(err, "Couldn't load this quiz. Please try again."));
      })
      .finally(() => setLoading(false));
  }, [bookId]);

  // Move focus to the results so screen-reader users hear the score.
  useEffect(() => {
    if (result) resultsRef.current?.focus();
  }, [result]);

  const answeredCount = quiz
    ? quiz.questions.filter((q) => answers[q.id] != null).length
    : 0;
  // 1-based numbers of the questions still open, for "Submit anyway?".
  const unanswered = quiz
    ? quiz.questions.flatMap((q, i) => (answers[q.id] == null ? [i + 1] : []))
    : [];

  function choose(questionId: number, choiceId: number) {
    setAnswers((a) => {
      const next = { ...a, [questionId]: choiceId };
      saveAnswers(bookId, next);
      return next;
    });
  }

  const submit = useCallback(async () => {
    if (!quiz) return;
    setSubmitting(true);
    setSubmitError(null);
    setConfirming(false);
    const payload: Record<string, number> = {};
    for (const [qid, cid] of Object.entries(answers)) payload[qid] = cid;
    try {
      const res = await submitQuiz(bookId, payload);
      saveAnswers(bookId, {});
      setResult(res);
      track("quiz_complete", { book: bookId, score: res.score, total: res.total });
      // Keep the header in step with the attempt we just made.
      setQuiz((q) =>
        q
          ? {
              ...q,
              attempts: q.attempts + 1,
              best_percent: res.best_percent,
              passed: q.passed || res.passed,
            }
          : q,
      );
    } catch (err) {
      setSubmitError(serverMessage(err, "Couldn't submit your answers. Please try again."));
    } finally {
      setSubmitting(false);
    }
  }, [quiz, answers, bookId]);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!quiz || answeredCount === 0 || submitting) return;
    if (answeredCount < quiz.questions.length) {
      setConfirming(true);
      // Take them to the first gap so "Keep answering" is one tap away.
      const first = quiz.questions.find((q) => answers[q.id] == null);
      if (first) {
        const el = document.getElementById(`question-${first.id}`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        el?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
      }
    } else void submit();
  }

  async function tryAgain() {
    setAnswers({});
    saveAnswers(bookId, {});
    setResult(null);
    setConfirming(false);
    setSubmitError(null);
    topRef.current?.scrollIntoView({ block: "start" });
    // Refetch so the header's best score / attempts reflect the last attempt.
    try {
      setQuiz(await getQuiz(bookId));
    } catch {
      /* keep the quiz we already have */
    }
  }

  const bookHref = `/books/${bookId}`;

  if (loading && validId)
    return (
      <Container>
        <PageLoader label="Loading quiz…" />
      </Container>
    );

  if (forbidden)
    return (
      <Container className="max-w-2xl space-y-4">
        <Alert kind="info">
          This quiz is for readers who own the book. Get the book to unlock it.
        </Alert>
        <Link href={bookHref} className={btnPrimary}>
          Go to the book page
        </Link>
      </Container>
    );

  if (noQuiz || !validId)
    return (
      <Container className="max-w-2xl space-y-4">
        <Alert kind="info">This book doesn&apos;t have a quiz yet.</Alert>
        <Link href={validId ? bookHref : "/books"} className={btnSecondary}>
          ← Back
        </Link>
      </Container>
    );

  if (error || !quiz)
    return (
      <Container className="max-w-2xl space-y-4">
        <Alert>{error ?? "Couldn't load this quiz. Please try again."}</Alert>
        <Link href={bookHref} className={btnSecondary}>
          ← Back to the book
        </Link>
      </Container>
    );

  const related = book?.related_books ?? [];
  const links = book?.links ?? [];

  return (
    <Container className="max-w-3xl space-y-6">
      <div ref={topRef} className="scroll-mt-20" />
      <header className={`${card} anim-fade-up space-y-2 p-5 sm:p-6`}>
        <Link href={bookHref} className={`text-sm hover:underline ${muted}`}>
          ← {book?.title ?? "Back to the book"}
        </Link>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">{quiz.title}</h1>
        {quiz.description && <p className={muted}>{quiz.description}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Badge>
            {quiz.question_count} question{quiz.question_count === 1 ? "" : "s"}
          </Badge>
          <Badge tone={quiz.passed ? "green" : "violet"}>
            {quiz.passed
              ? "🎓 Certificate earned"
              : `Score ${quiz.pass_percent}% to earn a certificate`}
          </Badge>
          {quiz.best_percent != null && (
            <Badge tone={quiz.passed ? "green" : "amber"}>
              Best score {Math.round(quiz.best_percent)}%{quiz.passed ? " · passed" : ""}
            </Badge>
          )}
          {quiz.attempts > 0 && (
            <span className={`text-xs ${muted}`}>
              {quiz.attempts} attempt{quiz.attempts === 1 ? "" : "s"}
            </span>
          )}
        </div>
      </header>

      {result ? (
        <ResultsView
          quiz={quiz}
          result={result}
          onRetry={tryAgain}
          bookHref={bookHref}
          containerRef={resultsRef}
          related={related}
          links={links}
        />
      ) : (
        <form onSubmit={onSubmit} className="space-y-5" noValidate>
          <div
            className={`sticky top-14 z-10 -mx-1 rounded-lg border border-zinc-200 bg-white/95 px-3 py-2 text-sm shadow-sm backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95`}
          >
            <div className="flex items-center justify-between">
              <span aria-live="polite" className="font-medium text-zinc-700 dark:text-zinc-300">
                {answeredCount} of {quiz.questions.length} answered
              </span>
            </div>
            <div
              className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
              aria-hidden="true"
            >
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{
                  width: `${
                    quiz.questions.length ? (answeredCount / quiz.questions.length) * 100 : 0
                  }%`,
                }}
              />
            </div>
          </div>

          {quiz.questions.map((q, qi) => (
            <fieldset
              key={q.id}
              id={`question-${q.id}`}
              className={`${card} scroll-mt-32 p-5 ${qi < 12 ? "anim-fade-up" : ""}`}
              style={qi < 12 ? { animationDelay: `${80 + qi * 40}ms` } : undefined}
            >
              <legend className="px-1 text-base font-semibold text-zinc-900 dark:text-zinc-100">
                <span className={`mr-1.5 text-sm font-normal ${muted}`}>
                  {qi + 1}.
                </span>
                {q.text}
              </legend>
              <div className="mt-3 space-y-2">
                {q.choices.map((c) => {
                  const checked = answers[q.id] === c.id;
                  return (
                    <label
                      key={c.id}
                      className={`flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 text-sm transition-colors focus-within:ring-2 focus-within:ring-zinc-900 dark:focus-within:ring-zinc-300 ${
                        checked
                          ? "border-zinc-900 bg-zinc-50 text-zinc-900 dark:border-zinc-300 dark:bg-zinc-800 dark:text-zinc-100"
                          : "border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800/60"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`q-${q.id}`}
                        value={c.id}
                        checked={checked}
                        onChange={() => choose(q.id, c.id)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-zinc-900 dark:accent-zinc-100"
                      />
                      <span>{c.text}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ))}

          {submitError && <Alert>{submitError}</Alert>}

          {confirming && (
            <Alert kind="info">
              <p>
                You&apos;ve answered {answeredCount} of {quiz.questions.length} questions.
                {unanswered.length > 0 && (
                  <>
                    {" "}Still open: question{unanswered.length === 1 ? "" : "s"}{" "}
                    {unanswered.map((n, i) => {
                      const q = quiz.questions[n - 1];
                      return (
                        <span key={n}>
                          {i > 0 && ", "}
                          <a
                            href={`#question-${q.id}`}
                            onClick={(e) => {
                              e.preventDefault();
                              const el = document.getElementById(`question-${q.id}`);
                              el?.scrollIntoView({ behavior: "smooth", block: "center" });
                              el?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
                            }}
                            className="font-semibold underline"
                          >
                            {n}
                          </a>
                        </span>
                      );
                    })}
                    .
                  </>
                )}{" "}
                Unanswered questions count as wrong. Submit anyway?
              </p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => void submit()} className={btnPrimary}>
                  Submit anyway
                </button>
                <button type="button" onClick={() => setConfirming(false)} className={btnSecondary}>
                  Keep answering
                </button>
              </div>
            </Alert>
          )}

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={answeredCount === 0 || submitting}
              className={btnPrimary}
            >
              {submitting ? "Submitting…" : "Submit answers"}
            </button>
            {answeredCount === 0 && (
              <span className={`text-sm ${muted}`}>Pick an answer to get started.</span>
            )}
          </div>
        </form>
      )}
    </Container>
  );
}

function ResultsView({
  quiz,
  result,
  onRetry,
  bookHref,
  containerRef,
  related,
  links,
}: {
  quiz: Quiz;
  result: QuizResult;
  onRetry: () => void;
  bookHref: string;
  containerRef: React.RefObject<HTMLDivElement | null>;
  related: Book[];
  links: NonNullable<Book["links"]>;
}) {
  const byQuestion = new Map(result.results.map((r) => [r.question_id, r]));
  const moreToPass = Math.max(0, neededToPass(result.total, result.pass_percent) - result.score);

  return (
    <div className="space-y-6">
      <div
        ref={containerRef}
        tabIndex={-1}
        aria-live="polite"
        className={`${card} anim-fade-up relative overflow-hidden p-6 text-center outline-none`}
      >
        {result.passed && <Confetti />}
        <p className={`text-sm ${muted}`}>Your score</p>
        <p className="mt-1 text-4xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
          {result.score} / {result.total}{" "}
          <span className={`text-2xl font-semibold ${muted}`}>
            · {Math.round(result.percent)}%
          </span>
        </p>
        <div className="mt-3">
          <span className="anim-pop inline-block" style={{ animationDelay: "250ms" }}>
          <Badge tone={result.passed ? "green" : "red"}>
            {result.passed ? "Passed" : "Not passed yet"}
          </Badge>
          </span>
        </div>
        <p className={`mt-2 text-sm ${muted}`}>
          Pass mark {result.pass_percent}% · Best score {Math.round(result.best_percent)}%
        </p>
        {!result.passed && moreToPass > 0 && (
          <p className="mt-2 text-sm font-medium text-zinc-800 dark:text-zinc-200">
            {moreToPass} more correct answer{moreToPass === 1 ? "" : "s"} to pass and earn your
            certificate.
          </p>
        )}
        {result.passed && result.certificate_code && (
          <CertificateStep code={result.certificate_code} />
        )}
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={onRetry} className={result.passed ? btnSecondary : btnPrimary}>
            Try again
          </button>
          <Link href={bookHref} className={btnSecondary}>
            Back to the book
          </Link>
        </div>
      </div>

      {result.passed && related.length > 0 && (
        <section
          aria-labelledby="next-up-heading"
          style={{ animationDelay: "80ms" }}
          className={`${card} anim-fade-up space-y-3 p-6`}
        >
          <div>
            <h2 id="next-up-heading" className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
              Next up
            </h2>
            <p className={`text-sm ${muted}`}>Nice work — keep the momentum going with one of these.</p>
          </div>
          <div className="flex flex-wrap gap-4">
            {related.slice(0, 3).map((b) => (
              <ShelfCard key={b.id} book={b} />
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="review-heading" className="space-y-4">
        <h2 id="review-heading" className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
          Review your answers
        </h2>
        {quiz.questions.map((q, qi) => {
          const r = byQuestion.get(q.id);
          return (
            <div
              key={q.id}
              className={`${card} p-5 ${qi < 12 ? "anim-fade-up" : ""}`}
              style={qi < 12 ? { animationDelay: `${120 + qi * 40}ms` } : undefined}
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  <span className={`mr-1.5 text-sm font-normal ${muted}`}>{qi + 1}.</span>
                  {q.text}
                </h3>
                {r && <Badge tone={r.correct ? "green" : "red"}>{r.correct ? "Correct" : "Incorrect"}</Badge>}
              </div>
              <ul className="mt-3 space-y-2">
                {q.choices.map((c) => {
                  const isCorrect = r?.correct_choice_id === c.id;
                  const isChosen = r?.chosen_choice_id === c.id;
                  const tone = isCorrect
                    ? "border-green-300 bg-green-50 text-green-900 dark:border-green-900/60 dark:bg-green-950/40 dark:text-green-200"
                    : isChosen
                      ? "border-red-300 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
                      : "border-zinc-200 text-zinc-600 dark:border-zinc-800 dark:text-zinc-400";
                  return (
                    <li
                      key={c.id}
                      className={`flex items-start justify-between gap-3 rounded-md border px-3 py-2 text-sm ${tone}`}
                    >
                      <span>{c.text}</span>
                      <span className="shrink-0 text-xs font-medium">
                        {isCorrect && isChosen
                          ? "✓ Your answer · correct"
                          : isCorrect
                            ? "✓ Correct answer"
                            : isChosen
                              ? "✗ Your answer"
                              : ""}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {r && r.chosen_choice_id == null && (
                <p className={`mt-2 text-sm ${muted}`}>You didn&apos;t answer this one.</p>
              )}
              {r?.explanation && (
                <p className="mt-3 rounded-md bg-zinc-50 px-3 py-2 text-sm text-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300">
                  <span className="font-medium">Why: </span>
                  {r.explanation}
                </p>
              )}
            </div>
          );
        })}
      </section>

      {(related.length > 0 || links.length > 0) && (
        <Reveal>
          <section aria-labelledby="keep-learning" className={`${card} space-y-5 p-6`}>
            <h2 id="keep-learning" className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
              Keep learning
            </h2>
            <BookShelf title="Related books" books={related} />
            <FurtherLinks links={links} />
          </section>
        </Reveal>
      )}
    </div>
  );
}

/** After passing: ask for the name to print (if none is set), then link to the
 * certificate. Certificates read the name live, so saving it later still works. */
function CertificateStep({ code }: { code: string }) {
  const { user, refreshUser } = useAuth();
  const [first, setFirst] = useState(user?.first_name ?? "");
  const [last, setLast] = useState(user?.last_name ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [skipped, setSkipped] = useState(false);
  const href = `/certificates/${encodeURIComponent(code)}`;
  const [saved, setSaved] = useState(false);
  const needsName = !(user?.first_name ?? "").trim() && !skipped && !saved;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!first.trim()) {
      setError("Enter the first name to print on your certificate.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateMe({ first_name: first.trim(), last_name: last.trim() });
      setSaved(true);
      await refreshUser();
    } catch (err) {
      setError(serverMessage(err, "Couldn't save your name. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  if (needsName)
    return (
      <form onSubmit={save} className="mx-auto mt-5 max-w-sm space-y-3 text-left" noValidate>
        <p className="text-center text-sm font-medium text-zinc-900 dark:text-zinc-100">
          🎓 You earned a certificate! What name should we print on it?
        </p>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
            First name
            <input
              value={first}
              onChange={(e) => setFirst(e.target.value)}
              autoComplete="given-name"
              maxLength={150}
              className={`${input} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Last name
            <input
              value={last}
              onChange={(e) => setLast(e.target.value)}
              autoComplete="family-name"
              maxLength={150}
              className={`${input} mt-1`}
            />
          </label>
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button type="submit" disabled={saving} className={btnCta}>
            {saving ? "Saving…" : "Save name and view certificate"}
          </button>
          <button
            type="button"
            onClick={() => setSkipped(true)}
            className={`text-sm underline ${muted}`}
          >
            Use my username
          </button>
        </div>
        <p className={`text-center text-xs ${muted}`}>You can change it later in Account.</p>
      </form>
    );

  return (
    <div className="mt-4">
      <Link href={href} className={btnCta}>
        <span aria-hidden="true">🎓</span> View your certificate
      </Link>
    </div>
  );
}
