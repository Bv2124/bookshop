"use client";

import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { Book } from "@/lib/types";
import BookCover, { thumbOf } from "@/components/BookCover";
import PreviewPlayer from "@/components/media/PreviewPlayer";
import PeekButton from "@/components/sample/PeekButton";
import { useVisibleInterval } from "@/lib/useVisibleInterval";
import { track } from "@/lib/analytics";

// pdf.js only loads once someone opens the Read tab.
const SamplePage = dynamic(() => import("@/components/sample/SamplePage"), {
  ssr: false,
  loading: () => <div className="h-80 w-60 animate-pulse rounded-md bg-white/70 shadow-2xl" />,
});

const FORMATS = [
  {
    key: "read",
    label: "Read",
    liveLabel: "Read page 1",
    icon: "📖",
    flag: "has_pdf",
    heading: "Read it in your browser",
    text: "A distraction-free reader with the comforts of paper and none of the weight.",
    points: ["Bookmarks & highlights", "Light, sepia and dark themes", "Resumes on your last page"],
    tint: "from-amber-400/30 via-orange-300/10",
  },
  {
    key: "listen",
    label: "Listen",
    liveLabel: "Play audio",
    icon: "🎧",
    flag: "has_audio",
    heading: "Listen on the go",
    text: "The audiobook picks up exactly where you stopped — on any device.",
    points: ["Speed control up to 2×", "Position syncs to the second", "Keep going while you commute"],
    tint: "from-indigo-400/30 via-violet-300/10",
  },
  {
    key: "watch",
    label: "Watch",
    liveLabel: "Watch clip",
    icon: "🎬",
    flag: "has_video",
    heading: "Watch it explained",
    text: "Some titles come with a video edition. Press play without leaving the page.",
    points: ["Streams in your browser", "Remembers your timestamp", "Full-screen on any screen"],
    tint: "from-rose-400/30 via-fuchsia-300/10",
  },
] as const;

type FormatKey = (typeof FORMATS)[number]["key"];

/** A real catalogue title per format that can be tried right here (null = demo). */
export type LiveBooks = Partial<Record<FormatKey, Book | null>>;

function fmtTime(total: number): string {
  const s = Math.max(0, Math.floor(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * "One book, every format": a live, no-sign-up demo of the three ways to enjoy a
 * title. Where the catalogue has one, each tab is the real thing: page 1 of a free
 * sample, a 30-second audio clip, a 30-second video clip (`live`). A format with
 * nothing to try falls back to an animated mock-up of the experience, and the
 * availability line always reflects the real book, so we never promise a format a
 * title does not have.
 */
export default function FormatShowcase({
  book,
  live = {},
  signupHref,
}: {
  book: Book | null;
  live?: LiveBooks;
  /** Shown to visitors as a quiet "claim your first pick" prompt (omit for members). */
  signupHref?: string;
}) {
  const [idx, setIdx] = useState(0);
  const hasLive = FORMATS.some((f) => live[f.key]);
  // Auto-advance until the visitor touches anything; never when there is a real
  // player to try (rotating it away mid-listen would be maddening).
  const [auto, setAuto] = useState(!hasLive);
  const [readFailed, setReadFailed] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const fmt = FORMATS[idx];
  const liveBook = fmt.key === "read" && readFailed ? null : (live[fmt.key] ?? null);
  // The title the panel is about: the live one when there is one.
  const shown = liveBook ?? book;
  const available = shown ? shown[fmt.flag] : false;

  // Advances only while the tour is on screen, the tab is visible and the visitor
  // hasn't asked for reduced motion.
  const rootRef = useRef<HTMLElement>(null);
  useVisibleInterval(() => setIdx((n) => (n + 1) % FORMATS.length), 6000, rootRef, { enabled: auto });

  function pick(i: number) {
    if (i !== idx) track("format_switch", { from: FORMATS[idx].key, to: FORMATS[i].key, where: "home_demo" });
    setIdx(i);
    setAuto(false);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const next = (idx + dir + FORMATS.length) % FORMATS.length;
    pick(next);
    tabRefs.current[next]?.focus();
  }

  const title = shown?.title ?? "Your next favourite book";

  return (
    <section
      ref={rootRef}
      id="formats"
      aria-labelledby="formats-heading"
      className="scroll-mt-28 overflow-hidden rounded-3xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-10 dark:border-white/10 dark:bg-white/5"
    >
      <div className="grid items-center gap-8 lg:grid-cols-[1fr_1.1fr]">
        {/* Copy + controls */}
        <div>
          <p className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-widest text-violet-700 dark:text-emerald-300">
            One book, every format
            {hasLive && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] tracking-wide text-rose-700 dark:text-rose-300">
                <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-500" /> Live demo · no sign-up
              </span>
            )}
          </p>
          <h2 id="formats-heading" className="mt-2 text-3xl font-extrabold leading-tight text-zinc-900 dark:text-white">
            Read it. Hear it. Watch it.
          </h2>
          <p className="mt-1 text-zinc-600 dark:text-zinc-300">
            {hasLive ? "Tap a format and try it right now. Your place follows you between them." : "Pick how you want to enjoy it."}
          </p>

          {/* Segmented control with a sliding thumb */}
          <div
            role="tablist"
            aria-label="Book formats"
            onKeyDown={onKeyDown}
            className="relative mt-5 grid grid-cols-3 rounded-full bg-zinc-100 p-1 dark:bg-white/10"
          >
            <span
              aria-hidden
              className="absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-full bg-white shadow transition-transform duration-300 ease-out motion-reduce:transition-none dark:bg-zinc-700"
              style={{ transform: `translateX(${idx * 100}%)` }}
            />
            {FORMATS.map((f, i) => (
              <button
                key={f.key}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`format-tab-${f.key}`}
                aria-selected={i === idx}
                aria-controls="format-panel"
                tabIndex={i === idx ? 0 : -1}
                onClick={() => pick(i)}
                className={`relative z-10 rounded-full px-3 py-2 text-sm font-semibold transition-colors ${
                  i === idx
                    ? "text-zinc-900 dark:text-white"
                    : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-white"
                }`}
              >
                <span aria-hidden className="mr-1">
                  {f.icon}
                </span>
                {live[f.key] ? (
                  <>
                    <span className="sm:hidden">{f.label}</span>
                    <span className="hidden sm:inline">{f.liveLabel}</span>
                  </>
                ) : (
                  f.label
                )}
              </button>
            ))}
          </div>

          <div key={fmt.key} className="anim-fade-up mt-6">
            <h3 className="text-xl font-bold text-zinc-900 dark:text-white">{fmt.heading}</h3>
            <p className="mt-1 text-zinc-600 dark:text-zinc-300">{fmt.text}</p>
            <ul className="mt-4 space-y-2 text-sm text-zinc-700 dark:text-zinc-300">
              {fmt.points.map((p, n) => (
                <li
                  key={p}
                  className="anim-fade-up flex items-center gap-2"
                  style={{ animationDelay: `${120 + n * 90}ms` }}
                >
                  <span
                    aria-hidden
                    className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/15 text-xs text-emerald-600 dark:text-emerald-300"
                  >
                    ✓
                  </span>
                  {p}
                </li>
              ))}
            </ul>

            <p
              className={`mt-5 inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${
                available
                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "bg-zinc-900/5 text-zinc-600 dark:bg-white/10 dark:text-zinc-300"
              }`}
            >
              <span aria-hidden>{available ? "●" : "○"}</span>
              {shown
                ? available
                  ? liveBook
                    ? `Now trying “${shown.title}”`
                    : `“${shown.title}” comes in this format`
                  : `Not every title has this format yet`
                : "Formats vary by title"}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Link
                href={available && shown ? `/books/${shown.id}` : "/books"}
                className="inline-block rounded-full bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white transition-transform hover:scale-105 dark:bg-white dark:text-zinc-900"
              >
                {available && shown ? "Open this book →" : `Browse the store →`}
              </Link>
              {liveBook && fmt.key === "read" && liveBook.has_sample && (
                <PeekButton
                  book={liveBook}
                  className="rounded-full border border-zinc-300 px-5 py-2.5 text-sm font-semibold text-zinc-800 hover:bg-zinc-900/5 dark:border-white/30 dark:text-white dark:hover:bg-white/10"
                >
                  Keep reading free
                </PeekButton>
              )}
            </div>
            {signupHref && (
              <p className="mt-4 text-sm text-zinc-600 dark:text-zinc-400">
                <span aria-hidden>🎁</span> Hooked?{" "}
                <Link href={signupHref} className="font-semibold text-violet-700 underline-offset-4 hover:underline dark:text-emerald-300">
                  Create a free account and claim your first pick
                </Link>
              </p>
            )}
          </div>
        </div>

        {/* Animated preview */}
        <div
          role="tabpanel"
          id="format-panel"
          aria-labelledby={`format-tab-${fmt.key}`}
          className={`relative flex min-h-80 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br ${fmt.tint} to-transparent p-5 ring-1 ring-zinc-900/10 dark:ring-white/10`}
        >
          <div key={`${fmt.key}-${liveBook?.id ?? "demo"}`} className="anim-fade-up flex w-full items-center justify-center">
            {fmt.key === "read" &&
              (liveBook ? (
                <SamplePage bookId={liveBook.id} title={liveBook.title} maxWidth={280} onError={() => setReadFailed(true)} />
              ) : (
                <ReadPreview book={book} title={title} />
              ))}
            {fmt.key === "listen" &&
              (liveBook ? (
                <LiveListen book={liveBook} onInteract={() => setAuto(false)} />
              ) : (
                <ListenPreview book={book} title={title} onInteract={() => setAuto(false)} />
              ))}
            {fmt.key === "watch" &&
              (liveBook ? (
                <PreviewPlayer book={liveBook} kind="video" className="w-full max-w-md" onPlay={() => setAuto(false)} />
              ) : (
                <WatchPreview book={book} title={title} onInteract={() => setAuto(false)} />
              ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- Read -- */

const LINE_WIDTHS = ["100%", "94%", "98%", "88%", "100%", "72%", "96%", "58%"];

function ReadPreview({ book, title }: { book: Book | null; title: string }) {
  const total = book?.page_count ?? 180;
  // An illustrative "resume point" ~38% in, whatever the book's length.
  const page = Math.max(1, Math.round(total * 0.38));
  return (
    <div className="relative w-64 rounded-lg bg-[#fffdf6] p-5 text-zinc-800 shadow-2xl ring-1 ring-black/5">
      {/* Bookmark ribbon drops in */}
      <span
        aria-hidden
        className="anim-drop-in absolute -top-1 right-5 h-8 w-4 bg-rose-500 [clip-path:polygon(0_0,100%_0,100%_100%,50%_75%,0_100%)]"
      />
      <p className="font-serif text-sm font-bold leading-tight">{title}</p>
      <div className="mt-3 space-y-2">
        {LINE_WIDTHS.map((w, i) => (
          <div key={i} className="relative">
            <div
              className="anim-fade-up h-2 rounded-full bg-zinc-300"
              style={{ width: w, animationDelay: `${150 + i * 70}ms` }}
            />
            {/* A highlight sweeping across one line, like a reader marking a passage */}
            {i === 2 && (
              <div
                aria-hidden
                className="anim-grow-x absolute -inset-y-0.5 left-0 rounded-full bg-yellow-300/70 mix-blend-multiply"
                style={{ width: "88%" }}
              />
            )}
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-center justify-between text-[10px] font-medium text-zinc-500">
        <span>
          Resume · page {page} of {total}
        </span>
        <span>{Math.round((page / total) * 100)}%</span>
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-zinc-200">
        <div className="h-full rounded-full bg-violet-500" style={{ width: `${(page / total) * 100}%` }} />
      </div>
    </div>
  );
}

/* -------------------------------------------------------- Live listen -- */

function LiveListen({ book, onInteract }: { book: Book; onInteract: () => void }) {
  return (
    <div className="w-full max-w-sm rounded-2xl bg-white/90 p-5 shadow-2xl ring-1 ring-black/5 backdrop-blur dark:bg-zinc-900/90 dark:ring-white/10">
      <div className="flex items-center gap-3">
        <div className="h-20 w-16 shrink-0 overflow-hidden rounded-md shadow ring-1 ring-black/10">
          <BookCover src={thumbOf(book)} title={book.title} className="h-full w-full" />
        </div>
        <div className="min-w-0">
          <p className="truncate font-semibold text-zinc-900 dark:text-white">{book.title}</p>
          {book.author_name && <p className="truncate text-sm text-zinc-600 dark:text-zinc-400">{book.author_name}</p>}
          <p className="mt-0.5 text-xs font-medium text-violet-700 dark:text-emerald-300">🎧 Audiobook · opening minutes</p>
        </div>
      </div>
      <PreviewPlayer book={book} kind="audio" className="mt-4" onPlay={onInteract} />
    </div>
  );
}

/* -------------------------------------------------------------- Listen -- */

const BARS = 30;
const SPEEDS = [1, 1.5, 2] as const;
const AUDIO_TOTAL = 2710;

function ListenPreview({
  book,
  title,
  onInteract,
}: {
  book: Book | null;
  title: string;
  onInteract: () => void;
}) {
  const [playing, setPlaying] = useState(false);
  const [sec, setSec] = useState(754);
  const [speed, setSpeed] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  useVisibleInterval(() => setSec((s) => (s + SPEEDS[speed]) % AUDIO_TOTAL), 1000, rootRef, {
    enabled: playing,
    ignoreReducedMotion: true, // the visitor pressed play: that is an explicit request
  });

  const playedBars = Math.round((sec / AUDIO_TOTAL) * BARS);

  return (
    <div ref={rootRef} className="w-full max-w-sm rounded-2xl bg-white/90 p-5 shadow-2xl ring-1 ring-black/5 backdrop-blur dark:bg-zinc-900/90 dark:ring-white/10">
      <div className="flex items-center gap-3">
        <div className="h-14 w-11 shrink-0 overflow-hidden rounded-md shadow ring-1 ring-black/10">
          <BookCover src={book ? thumbOf(book) : null} title={title} className="h-full w-full" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">{title}</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Chapter 3 · Audiobook</p>
        </div>
      </div>

      {/* Waveform */}
      <div className="mt-4 flex h-16 items-center gap-[3px]" aria-hidden>
        {Array.from({ length: BARS }, (_, i) => (
          <span
            key={i}
            className={`anim-wave block flex-1 rounded-full transition-colors ${
              i < playedBars ? "bg-violet-500" : "bg-zinc-300 dark:bg-zinc-600"
            }`}
            style={{
              height: `${28 + ((i * 37) % 72)}%`,
              animationDelay: `${(i % 9) * 0.11}s`,
              animationPlayState: playing ? "running" : "paused",
            }}
          />
        ))}
      </div>

      <div className="mt-1 flex justify-between text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
        <span>{fmtTime(sec)}</span>
        <span>{fmtTime(AUDIO_TOTAL)}</span>
      </div>

      <div className="mt-3 flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={() => {
            onInteract();
            setSec((s) => Math.max(0, s - 15));
          }}
          aria-label="Back 15 seconds"
          className="rounded-full px-2 py-1 text-xs font-semibold text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10"
        >
          ⟲ 15
        </button>
        <button
          type="button"
          onClick={() => {
            onInteract();
            setPlaying((p) => !p);
          }}
          aria-label={playing ? "Pause demo" : "Play demo"}
          aria-pressed={playing}
          className="relative flex h-12 w-12 items-center justify-center rounded-full bg-violet-600 text-lg text-white shadow-lg transition-transform hover:scale-105 active:scale-95"
        >
          {!playing && <span aria-hidden className="anim-ping absolute inset-0 rounded-full bg-violet-500" />}
          <span aria-hidden className="relative">
            {playing ? "❚❚" : "▶"}
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            onInteract();
            setSpeed((s) => (s + 1) % SPEEDS.length);
          }}
          aria-label={`Playback speed ${SPEEDS[speed]}×, change`}
          className="w-12 rounded-full px-2 py-1 text-xs font-semibold tabular-nums text-zinc-600 hover:bg-zinc-900/5 dark:text-zinc-300 dark:hover:bg-white/10"
        >
          {SPEEDS[speed]}×
        </button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- Watch -- */

const VIDEO_TOTAL = 596;

function WatchPreview({
  book,
  title,
  onInteract,
}: {
  book: Book | null;
  title: string;
  onInteract: () => void;
}) {
  const [playing, setPlaying] = useState(false);
  const [pct, setPct] = useState(34);

  const rootRef = useRef<HTMLDivElement>(null);
  useVisibleInterval(() => setPct((p) => (p + 0.5 >= 100 ? 0 : p + 0.5)), 300, rootRef, {
    enabled: playing,
    ignoreReducedMotion: true, // the visitor pressed play: that is an explicit request
  });

  return (
    <div ref={rootRef} className="w-full max-w-md overflow-hidden rounded-xl bg-zinc-950 shadow-2xl ring-1 ring-white/10">
      <div className="relative aspect-video">
        {/* Blurred cover as the "frame" */}
        {book && thumbOf(book) ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={thumbOf(book)!}
            alt=""
            aria-hidden
            loading="lazy"
            decoding="async"
            width={300}
            height={400}
            className={`absolute inset-0 h-full w-full scale-125 object-cover blur-md transition-opacity duration-500 ${
              playing ? "opacity-70" : "opacity-40"
            }`}
          />
        ) : (
          <div
            aria-hidden
            className="absolute inset-0 bg-gradient-to-br from-fuchsia-700 via-rose-600 to-orange-500 opacity-70"
          />
        )}
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/30" />
        <p className="absolute left-3 top-3 max-w-[70%] truncate text-xs font-semibold text-white/90">{title}</p>

        <button
          type="button"
          onClick={() => {
            onInteract();
            setPlaying((p) => !p);
          }}
          aria-label={playing ? "Pause demo" : "Play demo"}
          aria-pressed={playing}
          className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-xl text-zinc-900 shadow-xl transition-transform hover:scale-110 active:scale-95"
        >
          {!playing && <span aria-hidden className="anim-ping absolute inset-0 rounded-full bg-white" />}
          <span aria-hidden className="relative">
            {playing ? "❚❚" : "▶"}
          </span>
        </button>

        <div className="absolute inset-x-3 bottom-2">
          <div className="h-1 overflow-hidden rounded-full bg-white/30">
            <div className="h-full rounded-full bg-rose-500 transition-[width] duration-300 ease-linear" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-1 flex justify-between text-[10px] tabular-nums text-white/80">
            <span>{fmtTime((pct / 100) * VIDEO_TOTAL)}</span>
            <span>{fmtTime(VIDEO_TOTAL)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
