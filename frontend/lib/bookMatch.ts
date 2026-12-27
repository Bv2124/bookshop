// "Find your next obsession in 30 seconds": the no-login book-match quiz.
//
// Four playful questions -> an archetype ("Brain Profile") plus three picks from
// the real catalogue, one per format (ebook, audiobook, video), with the visitor's
// preferred format as the headline match. Everything here is pure (no React, no
// storage access beyond the two helpers at the bottom) so the scoring rules can be
// unit-tested. The hooks map onto real store category slugs; a format with no
// on-topic title still gets its best general pick, so the result never comes up
// empty while the catalogue has that format at all.

import { safeStorage } from "./storage";
import type { Book } from "./types";

/** Anchor id of the quiz section, and the event the hero raises to open it. */
export const MATCH_QUIZ_ID = "book-match";
export const OPEN_MATCH_QUIZ = "vaasi:open-match-quiz";

/** Scroll to the quiz and put focus on its question (from anywhere on the page). */
export function openMatchQuiz(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OPEN_MATCH_QUIZ));
}

export type Energy = "racing" | "drained" | "twist" | "levelup";
export type Sense = "read" | "listen" | "watch";
export type Hook = "code" | "monsters" | "secrets" | "habits";
export type TimeBudget = "sprint" | "deep" | "binge";
export type MatchFormat = "ebook" | "audiobook" | "video";

export interface Answers {
  energy: Energy;
  sense: Sense;
  hook: Hook;
  time: TimeBudget;
}

export interface QuizOption<K extends string> {
  key: K;
  emoji: string;
  label: string;
}

export interface QuizStep<K extends keyof Answers = keyof Answers> {
  key: K;
  kicker: string;
  question: string;
  options: QuizOption<Answers[K]>[];
}

export const QUIZ_STEPS: [QuizStep<"energy">, QuizStep<"sense">, QuizStep<"hook">, QuizStep<"time">] = [
  {
    key: "energy",
    kicker: "Energy check",
    question: "It's 9 PM on a Tuesday. What's your brain doing?",
    options: [
      { key: "racing", emoji: "🏃", label: "Running a mile a minute" },
      { key: "drained", emoji: "🪫", label: "Running on 2% battery" },
      { key: "twist", emoji: "🌀", label: "Craving a plot twist" },
      { key: "levelup", emoji: "🧗", label: "Wanting to level up a skill" },
    ],
  },
  {
    key: "sense",
    kicker: "Sensory mode",
    question: "How do you actually finish things?",
    options: [
      { key: "read", emoji: "🖍️", label: "Highlighting pages at my own pace" },
      { key: "listen", emoji: "🎧", label: "Hands-free while driving or doing chores" },
      { key: "watch", emoji: "🍿", label: "Watching it visually unfold" },
    ],
  },
  {
    key: "hook",
    kicker: "The hook",
    question: "Which rabbit hole are you falling into tonight?",
    options: [
      { key: "code", emoji: "🧬", label: "The code that secretly runs the world" },
      { key: "monsters", emoji: "🧟", label: "Monsters created by human arrogance" },
      { key: "secrets", emoji: "🗝️", label: "A secret someone would kill to keep" },
      { key: "habits", emoji: "🌱", label: "The tiny habits that quietly rewire a brain" },
    ],
  },
  {
    key: "time",
    kicker: "Time commitment",
    question: "How much time can you spare?",
    options: [
      { key: "sprint", emoji: "⚡", label: "15-minute sprint" },
      { key: "deep", emoji: "🤿", label: "1-hour deep dive" },
      { key: "binge", emoji: "🛋️", label: "Weekend binge" },
    ],
  },
];

/** Store category slugs (and title keywords) behind each rabbit hole. */
export const HOOKS: Record<Hook, { categories: string[]; keywords: string[] }> = {
  code: {
    categories: ["programming", "technology", "data-science"],
    keywords: ["python", "javascript", "code", "internet", "data", "stats", "algorithm"],
  },
  monsters: {
    categories: ["classics", "horror", "science-fiction"],
    keywords: ["frankenstein", "dracula", "monster", "vampire", "creature"],
  },
  secrets: {
    categories: ["mystery", "suspense", "crime", "thriller"],
    keywords: ["secret", "ledger", "murder", "missing", "silent", "last train"],
  },
  habits: {
    categories: [
      "habits-productivity",
      "mindfulness",
      "communication",
      "confidence",
      "personal-growth",
      "finance",
      "science-learning",
      "study-skills",
    ],
    keywords: ["habit", "mind", "brain", "study", "money", "confidence", "calm"],
  },
};

/** A softer nudge from the evening's mood. */
const ENERGY_CATEGORIES: Record<Energy, string[]> = {
  racing: ["technology", "programming", "data-science", "suspense", "thriller"],
  drained: ["mindfulness", "picture-books", "bedtime-stories", "animation", "free", "classics"],
  twist: ["mystery", "suspense", "crime", "thriller", "classics", "animation"],
  levelup: ["programming", "technology", "study-skills", "habits-productivity", "finance", "science-learning"],
};

export const PRIMARY_FORMAT: Record<Sense, MatchFormat> = {
  read: "ebook",
  listen: "audiobook",
  watch: "video",
};

export const FORMAT_ORDER: MatchFormat[] = ["ebook", "audiobook", "video"];

export const FORMAT_META: Record<MatchFormat, { label: string; icon: string; verb: string }> = {
  ebook: { label: "Ebook", icon: "📖", verb: "Read" },
  audiobook: { label: "Audiobook", icon: "🎧", verb: "Listen" },
  video: { label: "Video book", icon: "🎬", verb: "Watch" },
};

export function hasFormat(b: Book, f: MatchFormat): boolean {
  return f === "ebook" ? b.has_pdf : f === "audiobook" ? b.has_audio : b.has_video;
}

// ---- archetypes -------------------------------------------------------------

export interface Archetype {
  key: string;
  title: string;
  line: string;
  emoji: string;
  /** Tailwind gradient stops for the badge. */
  gradient: string;
}

const ENERGY_LOOK: Record<Energy, { emoji: string; gradient: string }> = {
  racing: { emoji: "🌙", gradient: "from-indigo-600 via-violet-600 to-fuchsia-600" },
  drained: { emoji: "🕯️", gradient: "from-amber-500 via-orange-500 to-rose-500" },
  twist: { emoji: "🔎", gradient: "from-slate-800 via-violet-800 to-rose-700" },
  levelup: { emoji: "🚀", gradient: "from-emerald-600 via-teal-600 to-sky-600" },
};

const ARCHETYPES: Record<Energy, Record<Sense, [string, string]>> = {
  racing: {
    read: ["The Midnight Strategist", "Your brain runs ten tabs at once, and you're annotating all of them."],
    listen: ["The Restless Wanderer", "You think best on the move, so your books have to keep up."],
    watch: ["The Visual Explorer", "Show you the map and you'll find three shortcuts nobody drew."],
  },
  drained: {
    read: ["The Cozy Page-Hoarder", "Blanket, lamp, one more chapter. Repeat until morning."],
    listen: ["The Night-Light Listener", "Eyes closed, imagination on. A good voice does the heavy lifting."],
    watch: ["The Couch Cinephile", "Low battery, high standards. Press play and let the story carry you."],
  },
  twist: {
    read: ["The Margin Detective", "You underline clues the author hasn't admitted are clues yet."],
    listen: ["The Earbud Sleuth", "You've solved it before the narrator finishes the sentence."],
    watch: ["The Twist Spotter", "You saw it coming in the first scene. You just didn't say anything."],
  },
  levelup: {
    read: ["The Quiet Overachiever", "Highlighter in hand, you're three skills ahead and still curious."],
    listen: ["The Commute Scholar", "Your daily drive is secretly a university lecture hall."],
    watch: ["The Tutorial Devourer", "Show you once and you'll have built it by bedtime."],
  },
};

export function archetypeFor(a: Pick<Answers, "energy" | "sense">): Archetype {
  const [title, line] = ARCHETYPES[a.energy][a.sense];
  return { key: `${a.energy}-${a.sense}`, title, line, ...ENERGY_LOOK[a.energy] };
}

// ---- scoring ----------------------------------------------------------------

function haystack(b: Book): string {
  return `${b.title} ${b.description ?? ""}`.toLowerCase();
}

/** Length in minutes for the format the book would be enjoyed in (null = unknown). */
export function minutesFor(b: Book, f: MatchFormat): number | null {
  if (f === "audiobook" && b.audio_duration) return b.audio_duration / 60;
  if (f === "video" && b.video_duration) return b.video_duration / 60;
  // ~2 minutes a page is a fair reading pace for these books.
  if (f === "ebook" && b.page_count) return b.page_count * 2;
  return null;
}

/** How well a title's length suits the time on offer (0..3). */
export function timeFit(minutes: number | null, time: TimeBudget): number {
  if (minutes == null) return 1;
  if (time === "sprint") return minutes <= 20 ? 3 : minutes <= 60 ? 1.5 : 0;
  if (time === "deep") return minutes > 10 && minutes <= 120 ? 3 : minutes <= 240 ? 1.5 : 0.5;
  return minutes >= 120 ? 3 : minutes >= 45 ? 2 : 0.5; // binge
}

export function scoreBook(b: Book, a: Answers, f: MatchFormat): number {
  const cat = b.category?.slug ?? "";
  const hook = HOOKS[a.hook];
  const text = haystack(b);
  let score = 0;
  if (cat && hook.categories.includes(cat)) score += 10;
  if (hook.keywords.some((k) => text.includes(k))) score += 6;
  if (cat && ENERGY_CATEGORIES[a.energy].includes(cat)) score += 3;
  score += timeFit(minutesFor(b, f), a.time);
  if (b.average_rating != null) score += b.average_rating / 5;
  // A clip or a sample can be tried right on the result card.
  if (f === "ebook" && b.has_sample) score += 1.5;
  if (f === "audiobook" && b.preview_media?.includes("audio")) score += 1.5;
  if (f === "video" && b.preview_media?.includes("video")) score += 1.5;
  if (Number(b.price) === 0) score += 0.5;
  return score;
}

export interface MatchPick {
  format: MatchFormat;
  book: Book;
  primary: boolean;
  /** True when the book sits in the chosen rabbit hole (not just the best fallback). */
  onTopic: boolean;
}

/**
 * Up to three picks, one per format, each a different book. The visitor's own
 * format is chosen first so it gets the strongest title. Owned books are skipped.
 * Ties go to the lower id, so the same answers always give the same picks.
 */
export function recommend(books: Book[], a: Answers): MatchPick[] {
  const primary = PRIMARY_FORMAT[a.sense];
  const order: MatchFormat[] = [primary, ...FORMAT_ORDER.filter((f) => f !== primary)];
  const taken = new Set<number>();
  const hook = HOOKS[a.hook];
  const picks: MatchPick[] = [];
  const unique = new Map<number, Book>();
  for (const b of books) if (!unique.has(b.id) && !b.is_owned) unique.set(b.id, b);

  for (const f of order) {
    let best: Book | null = null;
    let bestScore = -Infinity;
    for (const b of unique.values()) {
      if (taken.has(b.id) || !hasFormat(b, f)) continue;
      const s = scoreBook(b, a, f);
      if (s > bestScore || (s === bestScore && best && b.id < best.id)) {
        best = b;
        bestScore = s;
      }
    }
    if (!best) continue;
    taken.add(best.id);
    const cat = best.category?.slug ?? "";
    const text = haystack(best);
    picks.push({
      format: f,
      book: best,
      primary: f === primary,
      onTopic: hook.categories.includes(cat) || hook.keywords.some((k) => text.includes(k)),
    });
  }
  // Show them in a steady ebook / audiobook / video order; the primary is flagged.
  return picks.sort((x, y) => FORMAT_ORDER.indexOf(x.format) - FORMAT_ORDER.indexOf(y.format));
}

// ---- sharing ----------------------------------------------------------------

export function shareText(arch: Archetype, picks: MatchPick[], url: string): string {
  const top = picks.find((p) => p.primary) ?? picks[0];
  const pickLine = top ? ` My next obsession: “${top.book.title}”.` : "";
  return `I'm ${arch.title} ${arch.emoji} — ${arch.line}${pickLine} Find yours in 30 seconds: ${url}`;
}

// ---- persistence ("Brain Profile") -------------------------------------------

export const PROFILE_KEY = "vaasi_brain_profile_v1";

export interface BrainProfile {
  answers: Answers;
  /** Epoch ms. */
  at: number;
}

function isAnswers(x: unknown): x is Answers {
  const a = x as Answers;
  if (!a || typeof a !== "object") return false;
  return QUIZ_STEPS.every((step) => step.options.some((o) => o.key === a[step.key]));
}

export function parseProfile(raw: string | null): BrainProfile | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as BrainProfile;
    return isAnswers(v?.answers) && typeof v.at === "number" ? { answers: v.answers, at: v.at } : null;
  } catch {
    return null;
  }
}

export function loadProfile(): BrainProfile | null {
  return parseProfile(safeStorage.get(PROFILE_KEY));
}

export function saveProfile(answers: Answers): BrainProfile {
  const profile = { answers, at: Date.now() };
  safeStorage.set(PROFILE_KEY, JSON.stringify(profile));
  return profile;
}

export function clearProfile(): void {
  safeStorage.remove(PROFILE_KEY);
}
