"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject, SyntheticEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getBook, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { useAuth } from "@/lib/auth";
import { track } from "@/lib/analytics";
import { useMediaSrc } from "@/lib/useMediaSrc";
import { useMediaProgress } from "@/lib/useMediaProgress";
import { useMediaSession } from "@/lib/useMediaSession";
import { addActiveSeconds } from "@/lib/activeTime";
import { quickChecksEnabled } from "@/lib/quickChecks";
import { chapterEnd, chapterIndexAt, chaptersIn } from "@/lib/chapters";
import type { LocatedChapter } from "@/lib/chapters";
import { clock } from "@/lib/bookProgress";
import type { Book } from "@/lib/types";
import BookCover from "../BookCover";
import { useBottomNoticeShowing } from "../OfflineBanner";

/**
 * The app-wide audiobook engine. One <audio> element lives here, above the pages,
 * so a book keeps playing while the listener browses the store, opens their
 * library or reads along in the PDF: a mini-player takes over at the bottom of
 * the screen whenever the full player isn't showing. The listen page, the reader
 * (read-along) and the mini-player are all views onto this one engine.
 */

export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
export const BACK = 15;
export const FORWARD = 30;
const SPEED_KEY = "vaasi.audio.speed";
/** Seconds of listening in one session before the "save it for offline" nudge. */
export const NUDGE_AFTER_SECONDS = 600;

export type Sleep = { kind: "minutes"; minutes: number; n: number } | { kind: "chapter"; n: number };

function readSpeed(): number {
  try {
    const s = Number(localStorage.getItem(SPEED_KEY));
    return SPEEDS.includes(s) ? s : 1;
  } catch {
    return 1;
  }
}

/** Sleep timer end: a 3-second fade rather than an abrupt stop, then pause. */
function fadeOutAndPause(el: HTMLMediaElement | null) {
  if (!el || el.paused) return;
  const start = el.volume;
  let step = 0;
  const id = setInterval(() => {
    step += 1;
    el.volume = Math.max(0, start * (1 - step / 20));
    if (step >= 20) {
      clearInterval(id);
      el.pause();
      el.volume = start;
    }
  }, 150);
}

export interface AudioState {
  /** The book loaded into the engine (null = nothing). */
  bookId: number | null;
  book: Book | null;
  audioRef: RefObject<HTMLAudioElement | null>;
  /** The saved position has been fetched (resume decided). */
  ready: boolean;
  src: string | null;
  error: string | null;
  duration: number;
  current: number;
  savedPosition: number;
  /** Two or more position saves failed in a row: show "Not synced, retrying". */
  notSynced: boolean;
  playing: boolean;
  /** Playback was started for this book in this visit. */
  hasPlayed: boolean;
  finished: boolean;
  speed: number;
  volume: number;
  muted: boolean;
  sleep: Sleep | null;
  /** Seconds until the sleep timer stops playback. */
  sleepLeft: number;
  chapters: LocatedChapter[];
  /** Index into ``chapters`` of the one playing (-1 before the first). */
  chapterIndex: number;
  /** A chapter just finished: offer its practice questions. */
  checkpointChapter: number | null;
  /** Listened long enough in this visit to suggest a download. */
  longSession: boolean;
  load: (bookId: number) => void;
  close: () => void;
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  seek: (seconds: number) => void;
  skip: (delta: number) => void;
  setSpeed: (speed: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  startSleep: (mode: "chapter" | number | null) => void;
  setFinished: (finished: boolean) => void;
  clearCheckpoint: () => void;
}

const AudioContext = createContext<AudioState | null>(null);

export function useAudio(): AudioState {
  const ctx = useContext(AudioContext);
  if (!ctx) throw new Error("useAudio must be used inside <AudioProvider>");
  return ctx;
}

export function AudioProvider({ children }: { children: React.ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [bookId, setBookId] = useState<number | null>(null);
  const enabled = bookId !== null;
  const id = bookId ?? 0;

  const { mediaRef, duration, progressLoaded, savedPosition, syncFails, mediaProps } = useMediaProgress<HTMLAudioElement>({
    bookId: id,
    field: "audio_position",
    enabled,
  });
  const { data } = useApiData<Book>(enabled ? paths.book(id) : null, () => getBook(id));
  const book = data && data.id === bookId ? data : null;
  // Short-lived signed ticket rather than the account token (see useMediaSrc).
  const { src, error: srcError, local, fallbackToNetwork, renew } = useMediaSrc(id, "audio", enabled);

  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [playedBook, setPlayedBook] = useState<number | null>(null);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [speed, setSpeedState] = useState(readSpeed);
  const [volume, setVolumeState] = useState(1);
  const [muted, setMuted] = useState(false);
  const [sleep, setSleep] = useState<Sleep | null>(null);
  const [timerLeft, setTimerLeft] = useState(0);
  const [checkpointChapter, setCheckpointChapter] = useState<number | null>(null);
  const [longSession, setLongSession] = useState(false);

  const lastTick = useRef<{ wall: number; t: number } | null>(null);
  const chapterAt = useRef(-1);
  const listened = useRef(0);
  const startedFor = useRef<number | null>(null);

  // Signing out (or in as someone else) empties the player.
  const userId = user?.id ?? null;
  const [boundUser, setBoundUser] = useState<number | null>(userId);
  if (!authLoading && boundUser !== userId) {
    setBoundUser(userId);
    setBookId(null);
    setPlayedBook(null);
    setSleep(null);
  }

  // With no book, stop and let go of the stream (removing src alone keeps playing).
  useEffect(() => {
    const el = mediaRef.current;
    if (bookId !== null || !el) return;
    el.pause();
    if (el.hasAttribute("src")) {
      el.removeAttribute("src");
      el.load();
    }
  }, [bookId, mediaRef]);

  const chapters = useMemo(() => chaptersIn(book?.chapters, "audio_start"), [book]);
  const chapterIndex = chapterIndexAt(chapters, current);

  useMediaSession(mediaRef, {
    enabled: progressLoaded && Boolean(src),
    title: book?.title,
    artist: chapters[chapterIndex]?.title ?? book?.author_name,
    artwork: book?.cover_image,
    skipBack: BACK,
    skipForward: FORWARD,
  });

  // Sleep timer: tick once a second while it runs, then fade out and pause.
  useEffect(() => {
    if (sleep?.kind !== "minutes") return;
    const deadline = Date.now() + sleep.minutes * 60_000;
    const tick = () => {
      const left = Math.max(0, Math.round((deadline - Date.now()) / 1000));
      setTimerLeft(left);
      if (left === 0) {
        setSleep(null);
        fadeOutAndPause(mediaRef.current);
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [sleep, mediaRef]);

  const sleepLeft =
    sleep?.kind === "chapter"
      ? Math.max(0, (chapterEnd(chapters, chapterIndex, duration) - current) / (speed || 1))
      : sleep
        ? timerLeft
        : 0;

  function load(next: number) {
    if (next === bookId) return;
    mediaRef.current?.pause();
    setBookId(next);
    setCurrent(0);
    setPlaying(false);
    setFinished(false);
    setError(null);
    setSleep(null);
    setCheckpointChapter(null);
    setLongSession(false);
    lastTick.current = null;
    chapterAt.current = -1;
    listened.current = 0;
  }

  function close() {
    if (bookId !== null) track("mini_player", { book: bookId, action: "close" });
    mediaRef.current?.pause();
    setBookId(null);
    setPlayedBook(null);
    setSleep(null);
    setCheckpointChapter(null);
  }

  function play() {
    mediaRef.current?.play().catch(() => {});
  }

  function pause() {
    mediaRef.current?.pause();
  }

  function togglePlay() {
    const el = mediaRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  }

  function seek(seconds: number) {
    const el = mediaRef.current;
    const end = duration || (el && Number.isFinite(el.duration) ? el.duration : seconds);
    const to = Math.max(0, Math.min(seconds, end));
    if (el) el.currentTime = to;
    setCurrent(to);
    // A jump is not progress: don't count it as listening or a finished chapter.
    lastTick.current = null;
    chapterAt.current = chapterIndexAt(chapters, to);
  }

  function skip(delta: number) {
    seek((mediaRef.current?.currentTime ?? current) + delta);
  }

  function setSpeed(s: number) {
    setSpeedState(s);
    if (mediaRef.current) mediaRef.current.playbackRate = s;
    try {
      localStorage.setItem(SPEED_KEY, String(s));
    } catch {
      // Not remembered; harmless.
    }
  }

  function setVolume(v: number) {
    const el = mediaRef.current;
    const next = Math.max(0, Math.min(1, v));
    setVolumeState(next);
    setMuted(next === 0);
    if (el) {
      el.volume = next;
      el.muted = next === 0;
    }
  }

  function toggleMute() {
    const el = mediaRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setMuted(el.muted);
  }

  function startSleep(mode: "chapter" | number | null) {
    if (mode !== null) track("sleep_timer", { book: bookId, mode: mode === "chapter" ? "chapter" : `${mode}m` });
    setSleep((prev) => {
      if (mode === null) return null;
      const n = (prev?.n ?? 0) + 1;
      return mode === "chapter" ? { kind: "chapter", n } : { kind: "minutes", minutes: mode, n };
    });
  }

  function completeChapter(chapter: LocatedChapter | undefined) {
    if (!chapter || bookId === null) return;
    track("chapter_complete", { book: bookId, chapter: chapter.id, format: "listen" });
    if (book?.has_quiz && quickChecksEnabled()) setCheckpointChapter(chapter.id);
    if (sleep?.kind === "chapter") {
      setSleep(null);
      fadeOutAndPause(mediaRef.current);
    }
  }

  function onTimeUpdate(e: SyntheticEvent<HTMLAudioElement>) {
    const el = e.currentTarget;
    setCurrent(el.currentTime);
    mediaProps.onTimeUpdate(e);
    if (bookId === null) return;

    const now = performance.now();
    const prev = lastTick.current;
    lastTick.current = { wall: now, t: el.currentTime };
    // Only steady playback counts: no seeks, no gaps (a backgrounded tab, a stall).
    const wall = prev ? (now - prev.wall) / 1000 : 0;
    const moved = prev ? el.currentTime - prev.t : 0;
    const steady = !el.paused && wall > 0 && wall < 3 && moved >= 0 && moved < wall * (el.playbackRate || 1) + 1.5;
    if (steady) {
      addActiveSeconds(bookId, wall);
      listened.current += wall;
      if (!longSession && listened.current >= NUDGE_AFTER_SECONDS) setLongSession(true);
    }

    const idx = chapterIndexAt(chapters, el.currentTime);
    const before = chapterAt.current;
    chapterAt.current = idx;
    if (steady && before >= 0 && idx === before + 1) completeChapter(chapters[before]);
  }

  const value: AudioState = {
    bookId,
    book,
    audioRef: mediaRef,
    ready: progressLoaded,
    src,
    error: error || srcError,
    duration,
    current,
    savedPosition,
    notSynced: syncFails >= 2,
    playing,
    hasPlayed: playedBook !== null && playedBook === bookId,
    finished,
    speed,
    volume,
    muted,
    sleep,
    sleepLeft,
    chapters,
    chapterIndex,
    checkpointChapter,
    longSession,
    load,
    close,
    play,
    pause,
    togglePlay,
    seek,
    skip,
    setSpeed,
    setVolume,
    toggleMute,
    startSleep,
    setFinished,
    clearCheckpoint: () => setCheckpointChapter(null),
  };

  return (
    <AudioContext.Provider value={value}>
      {children}
      <MiniPlayer state={value} />
      <audio
        ref={mediaRef}
        src={src ?? undefined}
        preload="metadata"
        {...mediaProps}
        onLoadedMetadata={(e) => {
          e.currentTarget.playbackRate = speed;
          mediaProps.onLoadedMetadata(e);
        }}
        onTimeUpdate={onTimeUpdate}
        onPlay={() => {
          setPlaying(true);
          setPlayedBook(bookId);
          setFinished(false);
          lastTick.current = null;
          if (bookId !== null && startedFor.current !== bookId) {
            startedFor.current = bookId;
            track("listen_start", { book: bookId, offline: local });
          }
        }}
        onPause={() => {
          setPlaying(false);
          lastTick.current = null;
          mediaProps.onPause();
        }}
        onEnded={() => {
          setPlaying(false);
          if (chapters.length > 0 && chapterAt.current === chapters.length - 1) {
            completeChapter(chapters[chapters.length - 1]);
          }
          setFinished(true);
          setSleep(null);
          if (bookId !== null) track("listen_complete", { book: bookId });
          mediaProps.onEnded();
        }}
        onError={(e) => {
          if (bookId === null) return;
          // A broken offline copy (evicted, corrupt): stream it instead.
          if (local) {
            fallbackToNetwork();
            return;
          }
          void renew(e.currentTarget).then((retried) => {
            if (!retried) setError("Could not load audio. Make sure you own this book and an audiobook was uploaded.");
          });
        }}
        onCanPlay={() => setError(null)}
      />
    </AudioContext.Provider>
  );
}

/** Where the full player (or a view that drives the audio itself) is on screen. */
function playerOnScreen(pathname: string | null, bookId: number): boolean {
  if (!pathname) return false;
  return pathname === `/listen/${bookId}` || pathname.startsWith("/read/") || pathname.startsWith("/watch/");
}

function MiniPlayer({ state }: { state: AudioState }) {
  const pathname = usePathname();
  const noticeShowing = useBottomNoticeShowing();
  const { bookId, book, hasPlayed, playing, current, duration, chapters, chapterIndex } = state;
  if (bookId === null || !book || !hasPlayed || playerOnScreen(pathname, bookId)) return null;
  // Stay clear of other bottom layers: the book page's sticky buy bar (phones
  // only, ~72px) and the offline / server-waking notice stack.
  const onBookPage = /^\/books\/\d+\/?$/.test(pathname ?? "");
  const lift = [
    onBookPage ? "bottom-[5.25rem]" : "bottom-2",
    noticeShowing ? (onBookPage ? "mb-12" : "mb-12 sm:mb-10") : "",
  ].join(" ");

  const pct = duration > 0 ? (current / duration) * 100 : 0;
  const chapter = chapters[chapterIndex];
  const expand = () => track("mini_player", { book: bookId, action: "expand" });

  return (
    <div className={`mini-player fixed inset-x-2 ${lift} z-50 transition-[bottom,margin] duration-300 sm:inset-x-auto sm:bottom-4 sm:right-4 sm:w-[26rem]`} role="region" aria-label="Now playing">
      <div className="relative overflow-hidden rounded-2xl bg-zinc-900/95 text-white shadow-2xl shadow-black/40 ring-1 ring-white/10 backdrop-blur">
        <div className="flex items-center gap-3 p-2.5 pr-2">
          <Link href={`/listen/${bookId}`} onClick={expand} className="relative shrink-0" aria-label={`Open the player for ${book.title}`}>
            <BookCover src={book.cover_image} title={book.title} className={`h-12 w-12 rounded-lg transition-transform duration-500 ${playing ? "scale-100" : "scale-90"}`} />
            {playing && (
              <span className="absolute inset-x-0 bottom-1 flex h-3 items-end justify-center gap-[2px]" aria-hidden="true">
                {[0, 0.2, 0.4].map((d) => (
                  <span key={d} className="anim-wave w-[3px] rounded-full bg-white" style={{ height: "100%", animationDelay: `${d}s` }} />
                ))}
              </span>
            )}
          </Link>
          <Link href={`/listen/${bookId}`} onClick={expand} className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{book.title}</p>
            <p className="truncate text-xs text-white/60">
              {chapter ? chapter.title : book.author_name}
              <span className="tabular-nums"> · {clock(current)}{duration > 0 && ` / ${clock(duration)}`}</span>
              {state.notSynced && <span className="text-amber-300"> · Not synced, retrying…</span>}
            </p>
          </Link>
          <button onClick={() => state.skip(-BACK)} className="hidden rounded-full p-2 text-white/75 transition hover:bg-white/10 hover:text-white sm:block" aria-label={`Back ${BACK} seconds`}>
            <span className="text-[11px] font-bold tabular-nums">−{BACK}</span>
          </button>
          <button
            onClick={state.togglePlay}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-zinc-950 transition hover:scale-105 active:scale-95"
            aria-label={playing ? "Pause" : "Play"}
          >
            <svg key={playing ? "pause" : "play"} viewBox="0 0 24 24" className="anim-pop h-5 w-5" fill="currentColor" aria-hidden="true">
              {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5.5v13a1 1 0 001.5.86l10.5-6.5a1 1 0 000-1.72L9.5 4.64A1 1 0 008 5.5z" />}
            </svg>
          </button>
          <button onClick={() => state.skip(FORWARD)} className="rounded-full p-2 text-white/75 transition hover:bg-white/10 hover:text-white" aria-label={`Forward ${FORWARD} seconds`}>
            <span className="text-[11px] font-bold tabular-nums">+{FORWARD}</span>
          </button>
          <button onClick={state.close} className="rounded-full p-2 text-white/50 transition hover:bg-white/10 hover:text-white" aria-label="Close the player">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="h-0.5 bg-white/10" aria-hidden="true">
          <div className="h-full bg-indigo-400 transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
}
