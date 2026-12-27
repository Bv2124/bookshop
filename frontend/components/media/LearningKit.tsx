"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  answerCheckpoint,
  createAnnotation,
  createBookmark,
  deleteAnnotation,
  deleteBookmark,
  getCheckpoint,
  getStreak,
  listAnnotations,
  listBookmarks,
  paths,
  updateMe,
} from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { useAuth } from "@/lib/auth";
import { track } from "@/lib/analytics";
import { activeSecondsAdded } from "@/lib/activeTime";
import { downloadBook } from "@/lib/offline";
import { setQuickChecksEnabled, useQuickChecksEnabled } from "@/lib/quickChecks";
import { toast, toast as appToast } from "@/lib/toast";
import { useBookOffline } from "@/lib/useOffline";
import type { LocatedChapter } from "@/lib/chapters";
import type { Annotation, Bookmark, Checkpoint, CheckpointResult, MomentMedium, Streak } from "@/lib/types";

// Small learning pieces shared by the listen, watch and read screens: the daily
// goal chip, chapter lists, saved moments, end-of-chapter practice questions and
// the offline-download nudge. Every piece takes a `tone`: "dark" for the
// immersive players, "light" for pages that follow the site theme.

export type Tone = "dark" | "light";

const SURFACE: Record<Tone, string> = {
  dark: "bg-white/[0.06] text-white ring-1 ring-white/10",
  light: "bg-white text-zinc-900 ring-1 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-100 dark:ring-zinc-800",
};
const MUTED: Record<Tone, string> = {
  dark: "text-white/55",
  light: "text-zinc-500 dark:text-zinc-400",
};
const HOVER: Record<Tone, string> = {
  dark: "hover:bg-white/10",
  light: "hover:bg-zinc-100 dark:hover:bg-zinc-800",
};
const SOFT_BUTTON: Record<Tone, string> = {
  dark: "bg-white/10 text-white ring-1 ring-white/10 hover:bg-white/20",
  light: "bg-zinc-100 text-zinc-800 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700",
};

function localDay(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

// ---- Daily goal + streak ----------------------------------------------------

const GOALS = [5, 10, 15, 20, 30, 45, 60];
const GOAL_MET_KEY = "vaasi.goal.met";

/**
 * Streak flame and today's minutes against the daily goal, as a progress ring.
 * Today's total is the server's figure plus everything counted on this page since
 * (so it moves while you listen or read). Click to change the goal.
 */
export function GoalChip({ tone = "dark" }: { tone?: Tone }) {
  const { user } = useAuth();
  const { data: streak, reload } = useApiData<Streak>(user ? paths.streak() : null, getStreak);
  // What this page had already counted when the server total was read.
  const [base, setBase] = useState<{ at: Streak | undefined; added: number }>({ at: undefined, added: 0 });
  const [added, setAdded] = useState(0);
  const [open, setOpen] = useState(false);
  const [cheer, setCheer] = useState(false);

  if (streak !== base.at) setBase({ at: streak, added });

  useEffect(() => {
    const tick = () => setAdded(activeSecondsAdded());
    tick();
    const t = setInterval(tick, 5000);
    return () => clearInterval(t);
  }, []);

  const goal = streak?.daily_goal_minutes ?? 15;
  const seconds = (streak?.today_seconds ?? 0) + Math.max(0, added - base.added);
  const minutes = Math.floor(seconds / 60);
  const met = goal > 0 && minutes >= goal;

  // Celebrate once a day, the moment the goal is reached.
  useEffect(() => {
    if (!met || !streak) return;
    let already = false;
    try {
      already = localStorage.getItem(GOAL_MET_KEY) === localDay();
      localStorage.setItem(GOAL_MET_KEY, localDay());
    } catch {
      // Without storage we may cheer twice; harmless.
    }
    if (already) return;
    track("daily_goal_met", { goal });
    const show = setTimeout(() => setCheer(true), 0);
    const hide = setTimeout(() => setCheer(false), 4000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [met, streak, goal]);

  if (!user || !streak) return null;

  const pct = goal > 0 ? Math.min(1, seconds / (goal * 60)) : 0;
  const R = 9;
  const C = 2 * Math.PI * R;

  async function choose(g: number) {
    setOpen(false);
    try {
      await updateMe({ daily_goal_minutes: g });
      reload();
    } catch {
      // Keep the old goal on screen.
    }
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Your daily goal and streak"
        className={`inline-flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-xs font-semibold transition active:scale-95 ${SOFT_BUTTON[tone]}`}
      >
        <span className="relative inline-flex h-6 w-6 items-center justify-center">
          <svg viewBox="0 0 24 24" className="absolute inset-0 h-6 w-6 -rotate-90" aria-hidden="true">
            <circle cx="12" cy="12" r={R} fill="none" stroke="currentColor" strokeOpacity={0.2} strokeWidth={3} />
            {goal > 0 && (
              <circle
                cx="12"
                cy="12"
                r={R}
                fill="none"
                stroke={met ? "#10b981" : "#818cf8"}
                strokeWidth={3}
                strokeLinecap="round"
                strokeDasharray={C}
                strokeDashoffset={C * (1 - pct)}
                className="transition-[stroke-dashoffset] duration-700"
              />
            )}
          </svg>
          <span className="relative text-[10px]" aria-hidden="true">{met ? "✓" : "🔥"}</span>
        </span>
        <span className="tabular-nums">
          {streak.current_streak > 0 && `${streak.current_streak}d · `}
          {goal > 0 ? `${Math.min(minutes, 999)}/${goal} min` : `${minutes} min today`}
        </span>
      </button>
      {cheer && (
        <span className="anim-pop pointer-events-none absolute right-0 top-full z-50 mt-2 whitespace-nowrap rounded-full bg-emerald-500 px-3 py-1 text-xs font-bold text-white shadow-lg">
          🎉 Daily goal reached!
        </span>
      )}
      {open && (
        <>
          <button className="fixed inset-0 z-40 cursor-default" aria-label="Close" tabIndex={-1} onClick={() => setOpen(false)} />
          <div className={`anim-pop absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl p-3 text-sm shadow-2xl ${tone === "dark" ? "bg-zinc-900/95 text-white ring-1 ring-white/10 backdrop-blur" : SURFACE.light}`}>
            <p className="font-semibold">
              {streak.current_streak > 0 ? `🔥 ${streak.current_streak}-day streak` : "Start a streak today"}
            </p>
            <p className={`mt-0.5 text-xs ${MUTED[tone]}`}>
              {minutes} min with books today{streak.longest_streak > 0 && ` · best ${streak.longest_streak} days`}
            </p>
            <div className="mt-2 flex gap-1" aria-label="Last 7 days">
              {streak.last_7.map((on, i) => (
                <span key={i} className={`h-1.5 flex-1 rounded-full ${on ? "bg-emerald-400" : tone === "dark" ? "bg-white/15" : "bg-zinc-200 dark:bg-zinc-700"}`} />
              ))}
            </div>
            <p className={`mt-3 text-[10px] font-semibold uppercase tracking-widest ${MUTED[tone]}`}>Daily goal</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {GOALS.map((g) => (
                <button
                  key={g}
                  onClick={() => choose(g)}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${g === goal ? "bg-indigo-500 text-white" : SOFT_BUTTON[tone]}`}
                >
                  {g} min
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ---- Chapters ---------------------------------------------------------------

export function ChapterList({
  chapters,
  activeIndex,
  label,
  onPick,
  quickChecks = false,
  tone = "dark",
}: {
  chapters: LocatedChapter[];
  activeIndex: number;
  /** Where a chapter starts, as shown ("12:30", "p. 14"). */
  label: (c: LocatedChapter) => string;
  onPick: (c: LocatedChapter) => void;
  /** The book has end-of-chapter questions: show the on/off switch for them. */
  quickChecks?: boolean;
  tone?: Tone;
}) {
  if (chapters.length === 0) {
    return <p className={`px-1 py-3 text-sm ${MUTED[tone]}`}>This book has no chapter list yet.</p>;
  }
  return (
    <>
    <ol className="space-y-0.5">
      {chapters.map((c) => {
        const active = c.index === activeIndex;
        const done = c.index < activeIndex;
        return (
          <li key={c.id}>
            <button
              onClick={() => onPick(c)}
              aria-current={active ? "true" : undefined}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition ${
                active ? (tone === "dark" ? "bg-white/15" : "bg-indigo-50 text-indigo-900 dark:bg-indigo-500/15 dark:text-indigo-100") : HOVER[tone]
              }`}
            >
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ${
                  active ? "bg-indigo-500 text-white" : done ? "bg-emerald-500/20 text-emerald-500" : tone === "dark" ? "bg-white/10" : "bg-zinc-100 dark:bg-zinc-800"
                }`}
              >
                {done ? "✓" : c.index + 1}
              </span>
              <span className="min-w-0 flex-1 truncate">{c.title}</span>
              <span className={`shrink-0 text-xs tabular-nums ${MUTED[tone]}`}>{label(c)}</span>
            </button>
          </li>
        );
      })}
    </ol>
    {quickChecks && <QuickChecksSwitch tone={tone} />}
    </>
  );
}

/** On/off switch for the end-of-chapter questions, under the chapter list. */
function QuickChecksSwitch({ tone }: { tone: Tone }) {
  const on = useQuickChecksEnabled();
  return (
    <div className={`mt-2 flex items-center justify-between gap-3 border-t px-3 pt-3 text-sm ${tone === "dark" ? "border-white/10" : "border-zinc-200 dark:border-zinc-800"}`}>
      <span className="min-w-0">
        Quick check after each chapter
        <span className={`block text-xs ${MUTED[tone]}`}>Two short questions when you finish a chapter.</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Quick check after each chapter"
        onClick={() => setQuickChecksEnabled(!on)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
          on ? "bg-indigo-500" : tone === "dark" ? "bg-white/20" : "bg-zinc-300 dark:bg-zinc-700"
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${on ? "left-[22px]" : "left-0.5"}`}
        />
      </button>
    </div>
  );
}

/** Chapter boundaries drawn over a seek bar (positions as fractions 0–1). */
export function ChapterMarks({ chapters, duration, className = "" }: { chapters: LocatedChapter[]; duration: number; className?: string }) {
  if (!(duration > 0)) return null;
  return (
    <div className={`pointer-events-none absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 ${className}`} aria-hidden="true">
      {chapters
        .filter((c) => c.start > 0 && c.start < duration)
        .map((c) => (
          <span key={c.id} className="absolute top-0 h-full w-0.5 -translate-x-1/2 rounded-full bg-black/50" style={{ left: `${(c.start / duration) * 100}%` }} />
        ))}
    </div>
  );
}

// ---- Saved moments (bookmarks and notes at a time) -------------------------

type Moment =
  | { kind: "bookmark"; id: number; position: number; text: string }
  | { kind: "note"; id: number; position: number; text: string };

export function MomentsPanel({
  bookId,
  medium,
  position,
  format,
  onSeek,
  suggestLabel,
  tone = "dark",
}: {
  bookId: number;
  medium: Exclude<MomentMedium, "pdf">;
  /** The current playback time (seconds). */
  position: number;
  format: (seconds: number) => string;
  onSeek: (seconds: number) => void;
  /** Default label for a bookmark, e.g. the chapter's title. */
  suggestLabel?: string;
  tone?: Tone;
}) {
  const { data: bookmarks } = useApiData<Bookmark[]>(`/bookmarks/?book=${bookId}`, () => listBookmarks(bookId));
  const { data: notes } = useApiData<Annotation[]>(`/annotations/?book=${bookId}`, () => listAnnotations(bookId));
  const [writing, setWriting] = useState<{ at: number; text: string } | null>(null);
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const [busy, setBusy] = useState(false);
  // Moments deleted but still inside their Undo window (key -> commit now).
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const pendingDeletes = useRef(new Map<string, () => void>());
  useEffect(() => {
    const pending = pendingDeletes.current;
    // Leaving the player inside the Undo window: the delete still happens.
    return () => {
      pending.forEach((commit) => commit());
      pending.clear();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  const moments = useMemo<Moment[]>(() => {
    const list: Moment[] = [];
    for (const b of bookmarks ?? []) {
      if (b.medium === medium && b.position != null) list.push({ kind: "bookmark", id: b.id, position: b.position, text: b.label });
    }
    for (const n of notes ?? []) {
      if (n.medium === medium && n.position != null) list.push({ kind: "note", id: n.id, position: n.position, text: n.note || n.quoted_text });
    }
    return list.sort((a, b) => a.position - b.position);
  }, [bookmarks, notes, medium]);

  async function saveBookmark() {
    const at = Math.floor(position);
    setBusy(true);
    try {
      await createBookmark({ book: bookId, page: 1, medium, position: at, label: suggestLabel ?? "" });
      track("moment_saved", { book: bookId, medium, kind: "bookmark" });
      setToast({ text: `Saved ${format(at)}`, id: Date.now() });
    } catch {
      setToast({ text: "Couldn't save that. Try again.", id: Date.now() });
    } finally {
      setBusy(false);
    }
  }

  async function saveNote() {
    if (!writing || !writing.text.trim()) return;
    setBusy(true);
    try {
      await createAnnotation({ book: bookId, page: 1, medium, position: writing.at, note: writing.text.trim() });
      track("moment_saved", { book: bookId, medium, kind: "note" });
      setToast({ text: `Note saved at ${format(writing.at)}`, id: Date.now() });
      setWriting(null);
    } catch {
      setToast({ text: "Couldn't save that note. Try again.", id: Date.now() });
    } finally {
      setBusy(false);
    }
  }

  /** Hide the moment at once; the real delete waits out the Undo toast. */
  function remove(m: Moment) {
    const key = `${m.kind}-${m.id}`;
    const unhide = () =>
      setHidden((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    setHidden((prev) => new Set(prev).add(key));
    let done = false;
    const commit = () => {
      if (done) return;
      done = true;
      pendingDeletes.current.delete(key);
      void (m.kind === "bookmark" ? deleteBookmark(m.id) : deleteAnnotation(m.id)).catch(() => {
        unhide();
        setToast({ text: "Couldn't delete that. Try again.", id: Date.now() });
      });
    };
    const timer = setTimeout(commit, 7000);
    pendingDeletes.current.set(key, () => {
      clearTimeout(timer);
      commit();
    });
    appToast(m.kind === "bookmark" ? "Bookmark deleted" : "Note deleted", {
      duration: 7000,
      action: {
        label: "Undo",
        onClick: () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          pendingDeletes.current.delete(key);
          unhide();
        },
      },
    });
  }
  const visibleMoments = moments.filter((m) => !hidden.has(`${m.kind}-${m.id}`));

  return (
    <div className="relative">
      <div className="flex flex-wrap gap-2">
        <button onClick={saveBookmark} disabled={busy} className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition active:scale-95 disabled:opacity-50 ${SOFT_BUTTON[tone]}`}>
          <span aria-hidden="true">🔖</span> Bookmark {format(Math.floor(position))}
        </button>
        <button
          onClick={() => setWriting(writing ? null : { at: Math.floor(position), text: "" })}
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition active:scale-95 ${SOFT_BUTTON[tone]}`}
          aria-expanded={writing !== null}
        >
          <span aria-hidden="true">✎</span> Add a note
        </button>
      </div>

      {writing && (
        <div className="reader-panel-in mt-3">
          <label className={`text-xs ${MUTED[tone]}`} htmlFor={`note-${medium}`}>
            Note at {format(writing.at)}
          </label>
          <textarea
            id={`note-${medium}`}
            autoFocus
            rows={3}
            maxLength={2000}
            value={writing.text}
            onChange={(e) => setWriting({ ...writing, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void saveNote();
              e.stopPropagation(); // typing never drives the player
            }}
            placeholder="What stood out here?"
            className={`mt-1 w-full resize-none rounded-xl p-3 text-sm outline-none focus:ring-2 focus:ring-indigo-400 ${
              tone === "dark" ? "bg-black/30 text-white placeholder:text-white/35 ring-1 ring-white/10" : "bg-zinc-50 ring-1 ring-zinc-200 dark:bg-zinc-950 dark:ring-zinc-800"
            }`}
          />
          <div className="mt-2 flex justify-end gap-2">
            <button onClick={() => setWriting(null)} className={`rounded-full px-3 py-1.5 text-sm ${MUTED[tone]}`}>
              Cancel
            </button>
            <button onClick={saveNote} disabled={busy || !writing.text.trim()} className="rounded-full bg-indigo-500 px-4 py-1.5 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-50">
              Save note
            </button>
          </div>
        </div>
      )}

      {visibleMoments.length === 0 ? (
        <p className={`mt-4 text-sm ${MUTED[tone]}`}>Bookmark a moment or jot a note: they show up here, and one tap takes you back.</p>
      ) : (
        <ul className="mt-4 space-y-1">
          {visibleMoments.map((m) => (
            <li key={`${m.kind}-${m.id}`} className={`group flex items-start gap-3 rounded-xl px-2 py-2 transition ${HOVER[tone]}`}>
              <button onClick={() => onSeek(m.position)} className="shrink-0 rounded-md bg-indigo-500/20 px-2 py-0.5 text-xs font-semibold tabular-nums text-indigo-400 transition hover:bg-indigo-500 hover:text-white" aria-label={`Go to ${format(m.position)}`}>
                {format(m.position)}
              </button>
              <button onClick={() => onSeek(m.position)} className="min-w-0 flex-1 text-left text-sm">
                <span aria-hidden="true">{m.kind === "bookmark" ? "🔖 " : "✎ "}</span>
                {m.text || <span className={MUTED[tone]}>Bookmark</span>}
              </button>
              <button onClick={() => remove(m)} className={`-my-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-xs opacity-70 transition hover:opacity-100 focus-visible:opacity-100 [@media(hover:hover)]:sm:opacity-0 [@media(hover:hover)]:sm:group-hover:opacity-100 ${MUTED[tone]}`} aria-label={m.kind === "bookmark" ? "Delete bookmark" : "Delete note"}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}

      {toast && (
        <div key={toast.id} role="status" className="reader-toast pointer-events-none absolute -top-12 left-0 rounded-full bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
          {toast.text}
        </div>
      )}
    </div>
  );
}

// ---- End-of-chapter practice ------------------------------------------------

/**
 * Two quick questions about the chapter just finished. Answers are marked at
 * once with the explanation; nothing is graded or recorded as a quiz attempt.
 * Renders nothing when the chapter has no questions, or when the reader has
 * switched quick checks off (see lib/quickChecks.ts).
 */
export function CheckpointCard({
  bookId,
  chapterId,
  chapterTitle,
  format,
  onClose,
  tone = "dark",
}: {
  bookId: number;
  chapterId: number;
  chapterTitle?: string;
  format: "listen" | "watch" | "read";
  onClose: () => void;
  tone?: Tone;
}) {
  const [data, setData] = useState<{ chapter: number; checkpoint: Checkpoint | null } | null>(null);
  const [step, setStep] = useState(0);
  const [result, setResult] = useState<(CheckpointResult & { chosen: number }) | null>(null);
  const [score, setScore] = useState(0);
  const enabled = useQuickChecksEnabled();

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    getCheckpoint(bookId, chapterId)
      .then((c) => !cancelled && setData({ chapter: chapterId, checkpoint: c }))
      .catch(() => !cancelled && setData({ chapter: chapterId, checkpoint: null }));
    return () => {
      cancelled = true;
    };
  }, [bookId, chapterId, enabled]);

  const questions = data?.chapter === chapterId ? (data.checkpoint?.questions ?? []) : [];
  if (!enabled || questions.length === 0) return null;

  const q = questions[Math.min(step, questions.length - 1)];
  const done = step >= questions.length;

  async function answer(choice: number) {
    if (result) return;
    try {
      const r = await answerCheckpoint(bookId, q.id, choice);
      setResult({ ...r, chosen: choice });
      if (r.correct) setScore((s) => s + 1);
      track("checkpoint_answer", { book: bookId, chapter: chapterId, correct: r.correct, format });
    } catch {
      // Leave the question open; they can try again.
    }
  }

  function next() {
    setResult(null);
    setStep((s) => s + 1);
  }

  function turnOff() {
    setQuickChecksEnabled(false);
    track("checkpoint_disabled", { book: bookId, chapter: chapterId, format });
    onClose();
    toast(
      format === "read"
        ? "Quick checks are off. Turn them back on with the ? button in the toolbar (or press Q)."
        : "Quick checks are off. Turn them back on at the bottom of the Chapters list.",
      { duration: 6000 }
    );
  }

  return (
    <section className={`anim-pop relative rounded-2xl p-4 shadow-xl sm:p-5 ${SURFACE[tone]}`} aria-label="Chapter check">
      {/* Kicker and Skip share a row so a long chapter title wraps beside the
          button instead of running underneath it. */}
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 flex-1 pt-1 text-[10px] font-semibold uppercase leading-relaxed tracking-[0.2em] text-indigo-400">
          Quick check{chapterTitle ? ` · ${chapterTitle}` : ""}
        </p>
        <div className="-mr-1 -mt-1 flex shrink-0 items-center gap-0.5">
          <button
            onClick={turnOff}
            className={`rounded-full px-2 py-1 text-xs ${MUTED[tone]} ${HOVER[tone]}`}
            title="Stop showing these questions after each chapter"
          >
            Turn off
          </button>
          <span className={`text-xs ${MUTED[tone]}`} aria-hidden="true">·</span>
          <button
            onClick={onClose}
            className={`rounded-full px-2 py-1 text-xs ${MUTED[tone]} ${HOVER[tone]}`}
            aria-label="Skip the questions"
          >
            Skip
          </button>
        </div>
      </div>
      {done ? (
        <div className="mt-2">
          <p className="text-lg font-bold">
            {score === questions.length ? "Nailed it! 🎯" : score > 0 ? "Nice work 👏" : "Worth another look 🔁"}
          </p>
          <p className={`mt-1 text-sm ${MUTED[tone]}`}>
            {score} of {questions.length} right. {score < questions.length && "The explanations stick better the second time."}
          </p>
          <button onClick={onClose} className="mt-4 rounded-full bg-indigo-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-400 active:scale-95">
            Keep going
          </button>
        </div>
      ) : (
        <div key={q.id} className="reader-fade-in mt-2">
          <p className="font-semibold">{q.text}</p>
          <div className="mt-3 grid gap-2">
            {q.choices.map((c) => {
              const isRight = result && c.id === result.correct_choice_id;
              const isWrongPick = result && c.id === result.chosen && !result.correct;
              return (
                <button
                  key={c.id}
                  onClick={() => answer(c.id)}
                  disabled={Boolean(result)}
                  className={`rounded-xl px-3 py-2 text-left text-sm transition ${
                    isRight
                      ? "bg-emerald-500 text-white"
                      : isWrongPick
                        ? "bg-rose-500 text-white"
                        : `${SOFT_BUTTON[tone]} ${result ? "opacity-60" : "active:scale-[0.99]"}`
                  }`}
                >
                  {c.text}
                </button>
              );
            })}
          </div>
          {result && (
            <div className="reader-fade-in mt-3 flex flex-wrap items-end justify-between gap-3">
              <p className={`min-w-0 flex-1 text-sm ${MUTED[tone]}`}>
                <b className={result.correct ? "text-emerald-500" : "text-rose-400"}>{result.correct ? "Correct." : "Not quite."}</b>{" "}
                {result.explanation}
              </p>
              <button onClick={next} className="rounded-full bg-indigo-500 px-4 py-1.5 text-sm font-semibold text-white transition hover:bg-indigo-400 active:scale-95">
                {step + 1 < questions.length ? "Next" : "Finish"}
              </button>
            </div>
          )}
          <p className={`mt-3 text-xs tabular-nums ${MUTED[tone]}`}>
            {step + 1} / {questions.length}
          </p>
        </div>
      )}
    </section>
  );
}

// ---- Offline nudge ------------------------------------------------------------

const NUDGE_KEY = "vaasi.offlineNudge.dismissed";

function dismissedFor(bookId: number): boolean {
  try {
    return (JSON.parse(localStorage.getItem(NUDGE_KEY) || "[]") as number[]).includes(bookId);
  } catch {
    return false;
  }
}

/**
 * After a good stretch of listening: "Save it to this device". Shown once per
 * book (dismissing it is remembered), only where offline copies work and when
 * this one isn't saved yet.
 */
export function DownloadNudge({ book, kind, tone = "dark" }: { book: { id: number; title: string }; kind: "audio" | "video"; tone?: Tone }) {
  const offline = useBookOffline(book.id);
  const [dismissed, setDismissed] = useState(() => (typeof window === "undefined" ? true : dismissedFor(book.id)));
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const progress = offline.active[kind];

  const tracked = useRef(false);
  const show = !dismissed && offline.supported && offline.available !== false && (!offline.records[kind] || state !== "idle");
  useEffect(() => {
    if (show && !tracked.current) {
      tracked.current = true;
      track("offline_nudge", { book: book.id, kind, action: "shown" });
    }
  }, [show, book.id, kind]);
  if (!show) return null;

  function dismiss() {
    setDismissed(true);
    try {
      const list = JSON.parse(localStorage.getItem(NUDGE_KEY) || "[]") as number[];
      localStorage.setItem(NUDGE_KEY, JSON.stringify([...list.slice(-49), book.id]));
    } catch {
      // Shown again next time; harmless.
    }
  }

  async function save() {
    track("offline_nudge", { book: book.id, kind, action: "save" });
    setState("saving");
    try {
      await downloadBook(book, [kind]);
      setState("saved");
      setTimeout(dismiss, 2500);
    } catch {
      setState("failed");
    }
  }

  const pct = progress && progress.total > 0 ? Math.round((progress.loaded / progress.total) * 100) : null;

  return (
    <div className={`anim-fade-up flex items-center gap-3 rounded-2xl p-3 pr-2 text-sm ${SURFACE[tone]}`} role="status">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-lg" aria-hidden="true">
        {state === "saved" ? "✅" : "⬇"}
      </span>
      <p className="min-w-0 flex-1">
        {state === "saved" ? (
          <b>Saved. It will play even without a connection.</b>
        ) : state === "failed" ? (
          <>Couldn&apos;t save it. Check your storage and try again.</>
        ) : state === "saving" ? (
          <>Saving to this device{pct !== null && ` · ${pct}%`}…</>
        ) : (
          <>
            <b>Enjoying it?</b> <span className={MUTED[tone]}>Save it to this device for flights, commutes and bad signal.</span>
          </>
        )}
      </p>
      {state === "idle" || state === "failed" ? (
        <button onClick={save} className="shrink-0 rounded-full bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400 active:scale-95">
          Save offline
        </button>
      ) : null}
      {state !== "saving" && (
        <button onClick={dismiss} className={`shrink-0 rounded-full px-2 py-1 text-xs ${MUTED[tone]} ${HOVER[tone]}`} aria-label="Not now">
          ✕
        </button>
      )}
    </div>
  );
}
