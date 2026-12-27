"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import { getBook, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import type { Book } from "@/lib/types";
import { clock, timeLeftLabel } from "@/lib/bookProgress";
import BookCover from "./BookCover";
import FormatSwitcher from "./media/FormatSwitcher";
import FinishCard from "./media/FinishCard";
import { BACK, FORWARD, SPEEDS, useAudio } from "./media/AudioProvider";
import { ChapterList, ChapterMarks, CheckpointCard, DownloadNudge, GoalChip, MomentsPanel } from "./media/LearningKit";
import { Spinner } from "./ui";

const SLEEP_MINUTES = [5, 10, 15, 30, 45, 60];

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLInputElement && target.type !== "range")
  );
}

function SkipIcon({ seconds, forward }: { seconds: number; forward?: boolean }) {
  return (
    <span className="relative inline-flex h-11 w-11 items-center justify-center">
      <svg viewBox="0 0 24 24" className={`absolute inset-0 h-full w-full ${forward ? "-scale-x-100" : ""}`} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 12a8 8 0 108-8H8M8 4l3-3M8 4l3 3" />
      </svg>
      <span className="relative mt-0.5 text-[11px] font-bold tabular-nums">{seconds}</span>
    </span>
  );
}

/**
 * The full-screen audiobook player. Playback itself lives in the app-wide
 * AudioProvider (so it carries on in the mini-player when the listener leaves);
 * this page is the immersive view onto it.
 */
export default function AudioPlayer({ bookId }: { bookId: number }) {
  const audio = useAudio();
  // Cached by the book page, so the title and cover are usually there at once.
  const { data: book } = useApiData<Book>(paths.book(bookId), () => getBook(bookId));

  // Opening the page loads this book into the engine (a book already playing
  // just carries on).
  const loadRef = useRef(audio.load);
  useEffect(() => {
    loadRef.current = audio.load;
  });
  useEffect(() => {
    loadRef.current(bookId);
  }, [bookId]);

  const mine = audio.bookId === bookId;
  const ready = mine && audio.ready;
  const duration = mine ? audio.duration : 0;
  const current = mine ? audio.current : 0;
  const playing = mine && audio.playing;
  const { speed, volume, muted, sleep, sleepLeft, chapters, chapterIndex } = audio;

  // Position under the seek bar while it is being dragged.
  const [scrub, setScrub] = useState<number | null>(null);
  const [menu, setMenu] = useState<"speed" | "sleep" | null>(null);
  const [panel, setPanel] = useState<"chapters" | "moments">("chapters");
  const [resumeDismissed, setResumeDismissed] = useState(false);
  // A quick visual "+30" / "−15" flash on the skip buttons.
  const [nudge, setNudge] = useState<{ dir: "back" | "fwd"; id: number } | null>(null);

  // The "picked up where you left off" note fades away by itself.
  // A saved position at the very end isn't resumed (the hook starts over), so say nothing then.
  const savedPosition = mine ? audio.savedPosition : 0;
  const showResume =
    ready && duration > 0 && savedPosition > 5 && savedPosition < duration - 1 && !resumeDismissed && !audio.hasPlayed && !audio.finished;
  useEffect(() => {
    if (!showResume) return;
    const t = setTimeout(() => setResumeDismissed(true), 7000);
    return () => clearTimeout(t);
  }, [showResume]);

  useEffect(() => {
    if (!nudge) return;
    const t = setTimeout(() => setNudge(null), 500);
    return () => clearTimeout(t);
  }, [nudge]);

  function skip(delta: number) {
    audio.skip(delta);
    setNudge({ dir: delta < 0 ? "back" : "fwd", id: Date.now() });
  }

  function commitScrub() {
    if (scrub !== null) audio.seek(scrub);
    setScrub(null);
  }

  function changeSpeed(s: number) {
    setMenu(null);
    audio.setSpeed(s);
  }

  function startSleep(mode: "chapter" | number | null) {
    setMenu(null);
    audio.startSleep(mode);
  }

  function replay() {
    audio.setFinished(false);
    audio.seek(0);
    audio.play();
  }

  // Keyboard: Space/K play-pause, ←/J back, →/L forward, ↑↓ volume, M mute, [ ] speed.
  // Re-subscribed every render so the handler sees the latest state.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey || !mine) return;
      const onControl = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement;
      switch (e.key) {
        case " ":
          if (onControl) return; // the focused button handles its own Space
          audio.togglePlay();
          break;
        case "k":
          audio.togglePlay();
          break;
        case "ArrowLeft":
        case "j":
          skip(-BACK);
          break;
        case "ArrowRight":
        case "l":
          skip(FORWARD);
          break;
        case "ArrowUp":
          audio.setVolume(volume + 0.1);
          break;
        case "ArrowDown":
          audio.setVolume(volume - 0.1);
          break;
        case "m":
          audio.toggleMute();
          break;
        case "[":
          changeSpeed(SPEEDS[Math.max(0, SPEEDS.indexOf(speed) - 1)]);
          break;
        case "]":
          changeSpeed(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(speed) + 1)]);
          break;
        case "Escape":
          if (!menu) return;
          setMenu(null);
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const shown = scrub ?? current;
  const fill = duration > 0 ? (shown / duration) * 100 : 0;
  const percent = duration > 0 ? Math.round((current / duration) * 100) : 0;
  const remaining = Math.max(0, duration - current);
  const leftAtSpeed = timeLeftLabel(remaining / speed);
  const darkRange = { "--track": "rgb(255 255 255 / 0.18)", "--fill-color": "#ffffff" } as CSSProperties;
  const cover = book?.cover_image ?? null;
  const chapter = mine ? chapters[chapterIndex] : undefined;
  const checkpoint = mine && audio.checkpointChapter !== null ? chapters.find((c) => c.id === audio.checkpointChapter) : undefined;
  const error = mine ? audio.error : null;

  return (
    <section className="relative isolate flex min-h-[calc(100dvh-4rem-1px)] flex-col overflow-hidden bg-zinc-950 text-white">
      {/* Ambient backdrop: the cover, blurred, with two slow-drifting colour glows. */}
      {cover && (
        <div
          className="absolute inset-0 -z-10 scale-125 bg-cover bg-center opacity-50 blur-3xl transition-opacity duration-1000"
          style={{ backgroundImage: `url(${JSON.stringify(cover)})` }}
          aria-hidden="true"
        />
      )}
      <div
        className="anim-blob absolute -left-32 top-10 -z-10 h-96 w-96 rounded-full bg-indigo-600/30 blur-3xl"
        style={{ animationPlayState: playing ? "running" : "paused" }}
        aria-hidden="true"
      />
      <div
        className="anim-blob absolute -right-24 bottom-0 -z-10 h-[28rem] w-[28rem] rounded-full bg-rose-500/20 blur-3xl"
        style={{ animationPlayState: playing ? "running" : "paused", animationDelay: "-7s" }}
        aria-hidden="true"
      />
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-black/20 via-zinc-950/60 to-zinc-950" aria-hidden="true" />

      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-5 sm:px-6">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href={`/books/${bookId}`} className="group inline-flex min-w-0 items-center gap-1.5 text-sm text-white/70 transition hover:text-white">
            <span className="transition-transform group-hover:-translate-x-0.5" aria-hidden="true">←</span>
            <span className="truncate">{book?.title ?? "Back"}</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <GoalChip tone="dark" />
            {book && <FormatSwitcher book={book} current="listen" live={duration > 0 ? percent : null} tone="dark" />}
          </div>
        </div>

        {!ready || !book ? (
          <div className="flex flex-1 items-center justify-center text-white/60">
            <Spinner />
            <span className="ml-3 text-sm">Getting your audiobook ready…</span>
          </div>
        ) : (
          <>
            <div className="grid flex-1 items-center gap-8 py-8 md:grid-cols-[minmax(0,380px)_1fr] md:gap-12">
              {/* Cover: breathes while playing, settles back when paused. */}
              <div className="relative mx-auto w-60 sm:w-72 md:w-full">
                <div
                  className={`absolute -inset-6 -z-10 rounded-[2.5rem] bg-indigo-500/30 blur-2xl transition-opacity duration-700 ${playing ? "audio-glow opacity-100" : "opacity-0"}`}
                  aria-hidden="true"
                />
                <div className={`transition-transform duration-700 ease-out ${playing ? "scale-100" : "scale-[0.92]"}`}>
                  <BookCover src={cover} title={book.title} className="aspect-square w-full rounded-3xl shadow-2xl shadow-black/60 ring-1 ring-white/10" priority />
                </div>
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-indigo-300">
                  Audiobook
                  <span className="flex h-3.5 items-end gap-[3px]" aria-hidden="true">
                    {[0, 0.25, 0.5, 0.15].map((d, i) => (
                      <span
                        key={i}
                        className={`w-[3px] rounded-full bg-indigo-300 ${playing ? "anim-wave" : ""}`}
                        style={{ height: "100%", animationDelay: `${d}s`, transform: playing ? undefined : "scaleY(0.3)" }}
                      />
                    ))}
                  </span>
                </div>
                <h1 className="mt-2 text-3xl font-bold leading-tight sm:text-4xl">{book.title}</h1>
                <p className="mt-1 text-white/60">{book.author_name}</p>
                {chapter && (
                  <p key={chapter.id} className="reader-fade-in mt-3 text-sm text-white/80">
                    <span className="text-white/50">
                      Chapter {chapter.index + 1} of {chapters.length} ·{" "}
                    </span>
                    {chapter.title}
                  </p>
                )}

                {error && (
                  <p role="alert" className="mt-4 rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-200 ring-1 ring-red-500/30">
                    {error}
                  </p>
                )}

                {mine && audio.notSynced && (
                  <p role="status" className="mt-4 inline-flex rounded-full bg-amber-400/15 px-3 py-1 text-xs font-medium text-amber-200 ring-1 ring-amber-400/30">
                    Not synced, retrying…
                  </p>
                )}

                {showResume && (
                  <div className="anim-fade-up mt-4 inline-flex items-center gap-3 rounded-full bg-white/10 py-1.5 pl-4 pr-1.5 text-sm ring-1 ring-white/15 backdrop-blur">
                    <span>
                      Picked up where you left off, at <b className="tabular-nums">{clock(savedPosition)}</b>
                    </span>
                    <button
                      onClick={() => {
                        audio.seek(0);
                        setResumeDismissed(true);
                      }}
                      className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium transition hover:bg-white/25"
                    >
                      Start over
                    </button>
                  </div>
                )}

                {/* Seek bar, with a tick at every chapter */}
                <div className="relative mt-8">
                  <div className="relative">
                    <input
                      type="range"
                      min={0}
                      max={duration || 0}
                      value={shown}
                      step={1}
                      disabled={!duration}
                      onChange={(e) => setScrub(Number(e.target.value))}
                      onPointerUp={commitScrub}
                      onKeyUp={commitScrub}
                      onBlur={commitScrub}
                      aria-label="Seek"
                      aria-valuetext={`${clock(shown)} of ${clock(duration)}`}
                      className="reader-range w-full"
                      style={{ ...darkRange, "--fill": `${fill}%` } as CSSProperties}
                    />
                    <ChapterMarks chapters={chapters} duration={duration} />
                  </div>
                  {scrub !== null && (
                    <div
                      className="anim-pop pointer-events-none absolute -top-9 -translate-x-1/2 whitespace-nowrap rounded-md bg-white px-2 py-0.5 text-xs font-semibold tabular-nums text-zinc-900 shadow-lg"
                      style={{ left: `calc(${fill}% + ${8 - fill * 0.16}px)` }}
                    >
                      {clock(scrub)}
                    </div>
                  )}
                  <div className="mt-2 flex justify-between text-xs tabular-nums text-white/60">
                    <span>{clock(shown)}</span>
                    <span>−{clock(Math.max(0, duration - shown))}</span>
                  </div>
                </div>
                {duration > 0 && (
                  <p className="mt-1 text-xs text-white/50">
                    {percent}% listened{leftAtSpeed && ` · ${leftAtSpeed}${speed !== 1 ? ` at ${speed}×` : ""}`}
                  </p>
                )}

                {/* Transport */}
                <div className="mt-6 flex items-center justify-between gap-2 sm:justify-start sm:gap-6">
                  <div className="relative">
                    <button
                      onClick={() => setMenu(menu === "speed" ? null : "speed")}
                      aria-expanded={menu === "speed"}
                      aria-label={`Playback speed ${speed}×`}
                      title="Playback speed ( [ and ] )"
                      className="min-w-[3.5rem] rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold tabular-nums ring-1 ring-white/10 transition hover:bg-white/20 active:scale-95"
                    >
                      {speed}×
                    </button>
                    {menu === "speed" && (
                      <Menu onClose={() => setMenu(null)} label="Playback speed">
                        {SPEEDS.map((s) => (
                          <MenuItem key={s} active={s === speed} onClick={() => changeSpeed(s)}>
                            {s}×{s === 1 && <span className="ml-1 text-white/50">normal</span>}
                          </MenuItem>
                        ))}
                      </Menu>
                    )}
                  </div>

                  <button onClick={() => skip(-BACK)} className="relative rounded-full p-1 text-white/80 transition hover:scale-110 hover:text-white active:scale-90" aria-label={`Back ${BACK} seconds`} title={`Back ${BACK}s (←)`}>
                    <SkipIcon seconds={BACK} />
                    {nudge?.dir === "back" && <span key={nudge.id} className="audio-nudge absolute -top-4 left-1/2 text-xs font-bold text-indigo-300">−{BACK}</span>}
                  </button>

                  <button
                    onClick={audio.togglePlay}
                    aria-label={playing ? "Pause" : "Play"}
                    title={playing ? "Pause (Space)" : "Play (Space)"}
                    className="relative flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-white text-zinc-950 shadow-[0_12px_40px_-12px_rgba(255,255,255,0.6)] transition duration-200 hover:scale-105 active:scale-95"
                  >
                    {!audio.hasPlayed && <span className="anim-ping absolute inset-0 rounded-full bg-white/40" aria-hidden="true" />}
                    <svg key={playing ? "pause" : "play"} viewBox="0 0 24 24" className="anim-pop relative h-8 w-8" fill="currentColor" aria-hidden="true">
                      {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5.5v13a1 1 0 001.5.86l10.5-6.5a1 1 0 000-1.72L9.5 4.64A1 1 0 008 5.5z" />}
                    </svg>
                  </button>

                  <button onClick={() => skip(FORWARD)} className="relative rounded-full p-1 text-white/80 transition hover:scale-110 hover:text-white active:scale-90" aria-label={`Forward ${FORWARD} seconds`} title={`Forward ${FORWARD}s (→)`}>
                    <SkipIcon seconds={FORWARD} forward />
                    {nudge?.dir === "fwd" && <span key={nudge.id} className="audio-nudge absolute -top-4 left-1/2 text-xs font-bold text-indigo-300">+{FORWARD}</span>}
                  </button>

                  <div className="relative">
                    <button
                      onClick={() => setMenu(menu === "sleep" ? null : "sleep")}
                      aria-expanded={menu === "sleep"}
                      aria-label={sleep ? `Sleep timer: ${clock(sleepLeft)} left` : "Sleep timer"}
                      title={sleep?.kind === "chapter" ? "Stops at the end of this chapter" : "Sleep timer"}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold ring-1 transition active:scale-95 ${
                        sleep ? "bg-indigo-500/30 text-indigo-100 ring-indigo-400/40" : "bg-white/10 ring-white/10 hover:bg-white/20"
                      }`}
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" aria-hidden="true">
                        <path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" />
                      </svg>
                      {sleep ? <span className="tabular-nums">{clock(sleepLeft)}</span> : <span className="max-sm:sr-only">Sleep</span>}
                    </button>
                    {menu === "sleep" && (
                      <Menu onClose={() => setMenu(null)} label="Sleep timer" align="right">
                        {chapters.length > 0 && (
                          <MenuItem active={sleep?.kind === "chapter"} onClick={() => startSleep("chapter")}>
                            End of chapter
                          </MenuItem>
                        )}
                        {SLEEP_MINUTES.map((m) => (
                          <MenuItem key={m} active={sleep?.kind === "minutes" && sleep.minutes === m} onClick={() => startSleep(m)}>
                            {m} minutes
                          </MenuItem>
                        ))}
                        {sleep && (
                          <MenuItem onClick={() => startSleep(null)}>
                            <span className="text-rose-300">Turn off</span>
                          </MenuItem>
                        )}
                      </Menu>
                    )}
                  </div>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-white/45">
                  <label className="hidden items-center gap-2 sm:flex">
                    <button onClick={audio.toggleMute} className="text-white/70 hover:text-white" aria-label={muted ? "Unmute" : "Mute"} title="Mute (M)">
                      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M11 5L6 9H3v6h3l5 4z" />
                        {muted || volume === 0 ? <path d="M22 9l-6 6M16 9l6 6" /> : <path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13" />}
                      </svg>
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={muted ? 0 : volume}
                      onChange={(e) => audio.setVolume(Number(e.target.value))}
                      aria-label="Volume"
                      className="reader-range w-28"
                      style={{ ...darkRange, "--fill": `${(muted ? 0 : volume) * 100}%` } as CSSProperties}
                    />
                  </label>
                  <span className="hidden md:inline">
                    <Key>Space</Key> play · <Key>←</Key> <Key>→</Key> skip · <Key>[</Key> <Key>]</Key> speed
                  </span>
                </div>

                {audio.longSession && book.has_audio && (
                  <div className="mt-6">
                    <DownloadNudge book={book} kind="audio" tone="dark" />
                  </div>
                )}
              </div>
            </div>

            {checkpoint && (
              <div className="mx-auto mb-6 w-full max-w-2xl">
                <CheckpointCard
                  bookId={bookId}
                  chapterId={checkpoint.id}
                  chapterTitle={checkpoint.title}
                  format="listen"
                  onClose={audio.clearCheckpoint}
                  tone="dark"
                />
              </div>
            )}

            {/* Chapters and saved moments */}
            <div className="mb-4 rounded-3xl bg-black/25 p-2 ring-1 ring-white/10 backdrop-blur sm:p-3">
              <div className="flex gap-1 p-1" role="tablist" aria-label="Chapters and moments">
                {(
                  [
                    ["chapters", `Chapters${chapters.length ? ` · ${chapters.length}` : ""}`],
                    ["moments", "Bookmarks & notes"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={panel === key}
                    onClick={() => setPanel(key)}
                    className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${panel === key ? "bg-white text-zinc-900" : "text-white/70 hover:bg-white/10 hover:text-white"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div key={panel} className="reader-fade-in max-h-80 overflow-y-auto p-2" role="tabpanel">
                {panel === "chapters" ? (
                  <ChapterList
                    chapters={chapters}
                    activeIndex={chapterIndex}
                    label={(c) => clock(c.start)}
                    onPick={(c) => {
                      audio.seek(c.start);
                      audio.play();
                    }}
                    quickChecks={!!book?.has_quiz}
                  />
                ) : (
                  <MomentsPanel
                    bookId={bookId}
                    medium="audio"
                    position={current}
                    format={clock}
                    onSeek={(t) => audio.seek(t)}
                    suggestLabel={chapter?.title}
                  />
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {mine && audio.finished && book && <FinishCard book={book} finished="listen" onReplay={replay} onClose={() => audio.setFinished(false)} />}
    </section>
  );
}

function Menu({
  children,
  label,
  onClose,
  align = "left",
}: {
  children: React.ReactNode;
  label: string;
  onClose: () => void;
  align?: "left" | "right";
}) {
  return (
    <>
      {/* Click-away layer */}
      <button className="fixed inset-0 z-40 cursor-default" aria-label="Close menu" tabIndex={-1} onClick={onClose} />
      <div
        role="menu"
        aria-label={label}
        className={`anim-pop absolute bottom-full z-50 mb-2 min-w-[9rem] overflow-hidden rounded-2xl bg-zinc-900/95 p-1 text-sm shadow-2xl ring-1 ring-white/10 backdrop-blur ${align === "right" ? "right-0" : "left-0"}`}
      >
        <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-widest text-white/40">{label}</p>
        {children}
      </div>
    </>
  );
}

function MenuItem({ children, active = false, onClick }: { children: React.ReactNode; active?: boolean; onClick: () => void }) {
  return (
    <button
      role="menuitemradio"
      aria-checked={active}
      onClick={onClick}
      className={`flex w-full items-center rounded-xl px-3 py-2 text-left transition ${active ? "bg-white text-zinc-900" : "text-white/85 hover:bg-white/10"}`}
    >
      {children}
    </button>
  );
}

function Key({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-white/70">{children}</kbd>;
}
