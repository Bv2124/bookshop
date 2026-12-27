"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import { getBook, getMediaTicket, mediaUrlWithTicket, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { track } from "@/lib/analytics";
import { useMediaSrc } from "@/lib/useMediaSrc";
import type { Book } from "@/lib/types";
import { useMediaProgress } from "@/lib/useMediaProgress";
import { useMediaSession } from "@/lib/useMediaSession";
import { youtubeEmbedUrl } from "@/lib/youtube";
import { clock, timeLeftLabel } from "@/lib/bookProgress";
import { addActiveSeconds } from "@/lib/activeTime";
import { chapterIndexAt, chaptersIn } from "@/lib/chapters";
import FormatSwitcher from "./media/FormatSwitcher";
import FinishCard from "./media/FinishCard";
import { useAudio } from "./media/AudioProvider";
import { quickChecksEnabled } from "@/lib/quickChecks";
import { ChapterList, ChapterMarks, CheckpointCard, GoalChip, MomentsPanel } from "./media/LearningKit";
import { Spinner } from "./ui";

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const CC_KEY = "vaasi.video.captions";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLInputElement && target.type !== "range")
  );
}

function readCaptionsPref(): boolean {
  try {
    return localStorage.getItem(CC_KEY) === "1";
  } catch {
    return false;
  }
}

type WebkitVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

export default function VideoPlayer({ bookId }: { bookId: number }) {
  const {
    mediaRef: videoRef,
    duration,
    savedPosition,
    progressLoaded,
    syncFails,
    mediaProps,
  } = useMediaProgress<HTMLVideoElement>({ bookId, field: "video_position" });
  // Cached by the book page, so this is usually instant and costs no request.
  const { data: book, loading } = useApiData<Book>(paths.book(bookId), () => getBook(bookId));
  const audio = useAudio();
  const ready = !loading;
  const wrapRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [finished, setFinished] = useState(false);
  const [resumeDismissed, setResumeDismissed] = useState(false);
  const [moreText, setMoreText] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [menu, setMenu] = useState<"speed" | null>(null);
  // Phones: double-tap the left / right half to skip 10 s (YouTube-style).
  const [seekFlash, setSeekFlash] = useState<{ side: "back" | "forward"; id: number } | null>(null);
  const lastPointer = useRef<string>("mouse");
  const tapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [chromeShown, setChromeShown] = useState(true);
  const [hover, setHover] = useState<{ pct: number; t: number } | null>(null);
  const [captionsOn, setCaptionsOn] = useState(readCaptionsPref);
  const [captions, setCaptions] = useState<{ book: number; url: string } | null>(null);
  const [panel, setPanel] = useState<"chapters" | "moments">("chapters");
  const [checkpointChapter, setCheckpointChapter] = useState<number | null>(null);
  const started = useRef(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastTick = useRef<{ wall: number; t: number } | null>(null);
  const chapterAt = useRef(-1);

  // YouTube links play in an embedded iframe; external (CDN) videos play
  // directly; uploaded/private videos stream through the ticketed endpoint.
  // Progress is only tracked for the <video> paths: a plain YouTube embed
  // can't report its position to the page (that needs the IFrame Player API),
  // so imported YouTube videos never update video_position/percent.
  const ytEmbed = youtubeEmbedUrl(book?.video_url);
  const isExternal = Boolean(book?.video_url);
  // Only mint a ticket for uploaded files — an external URL needs no credential.
  // The ticket request starts at once, in parallel with the book metadata (an
  // external link switches it off the moment the book arrives), instead of
  // waiting for the metadata first. A saved offline copy is preferred.
  const {
    src: ticketedSrc,
    error: ticketError,
    local,
    fallbackToNetwork,
    renew,
  } = useMediaSrc(bookId, "video", !isExternal);
  const src = isExternal ? book?.video_url : ticketedSrc;
  const srcError = isExternal ? null : ticketError;
  const nativeVideo = ready && !ytEmbed;
  const chapters = useMemo(() => chaptersIn(book?.chapters, "video_start"), [book]);
  const chapterIndex = chapterIndexAt(chapters, current);
  const chapter = chapters[chapterIndex];

  useMediaSession(videoRef, {
    enabled: nativeVideo && Boolean(src),
    title: book?.title,
    artist: chapter?.title ?? book?.author_name,
    artwork: book?.cover_image,
    skipBack: 10,
    skipForward: 10,
  });

  // Subtitles: a short-lived ticket, loaded through the same-origin /api proxy
  // so the <track> needs no CORS.
  const hasCaptions = Boolean(book?.has_captions) && nativeVideo;
  useEffect(() => {
    if (!hasCaptions) return;
    let cancelled = false;
    getMediaTicket(bookId, "captions")
      .then(({ ticket }) => {
        if (!cancelled) setCaptions({ book: bookId, url: mediaUrlWithTicket(bookId, "captions", ticket, { sameOrigin: true }) });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hasCaptions, bookId]);
  const captionsUrl = captions?.book === bookId ? captions.url : null;

  // Keep the text track's mode in step with the CC button.
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !captionsUrl) return;
    const sync = () => {
      for (const t of Array.from(el.textTracks)) t.mode = captionsOn ? "showing" : "hidden";
    };
    sync();
    el.textTracks.addEventListener?.("addtrack", sync);
    return () => el.textTracks.removeEventListener?.("addtrack", sync);
  }, [captionsOn, captionsUrl, videoRef]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === wrapRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => () => clearTimeout(hideTimer.current), []);

  const showResume = nativeVideo && progressLoaded && duration > 0 && savedPosition > 3 && savedPosition < duration - 1 && !resumeDismissed && !finished;
  useEffect(() => {
    if (!showResume) return;
    const t = setTimeout(() => setResumeDismissed(true), 7000);
    return () => clearTimeout(t);
  }, [showResume]);

  /** Controls show on any movement, then fade out after a moment of playback. */
  function wake() {
    setChromeShown(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setChromeShown(false), 2600);
  }

  useEffect(() => {
    if (!seekFlash) return;
    const t = setTimeout(() => setSeekFlash(null), 650);
    return () => clearTimeout(t);
  }, [seekFlash]);
  useEffect(() => () => clearTimeout(tapTimer.current), []);

  /** Clicks on the picture. Mouse: play/pause. Touch: a single tap plays or
   *  pauses (after a short wait), a double tap skips 10 s on that side. */
  function onVideoClick(e: React.MouseEvent<HTMLVideoElement>) {
    if (lastPointer.current !== "touch") {
      togglePlay();
      return;
    }
    wake();
    if (tapTimer.current !== undefined) {
      clearTimeout(tapTimer.current);
      tapTimer.current = undefined;
      const box = e.currentTarget.getBoundingClientRect();
      const forward = e.clientX - box.left > box.width / 2;
      seekBy(forward ? 10 : -10);
      setSeekFlash({ side: forward ? "forward" : "back", id: Date.now() });
      return;
    }
    tapTimer.current = setTimeout(() => {
      tapTimer.current = undefined;
      togglePlay();
    }, 260);
  }

  function togglePlay() {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  }

  function seekTo(t: number) {
    const el = videoRef.current;
    if (!el) return;
    const end = Number.isFinite(el.duration) ? el.duration : t;
    el.currentTime = Math.max(0, Math.min(t, end));
    setCurrent(el.currentTime);
    lastTick.current = null;
    chapterAt.current = chapterIndexAt(chapters, el.currentTime);
  }

  function seekBy(delta: number) {
    const el = videoRef.current;
    if (el) seekTo(el.currentTime + delta);
  }

  function changeSpeed(s: number) {
    setSpeed(s);
    setMenu(null);
    if (videoRef.current) videoRef.current.playbackRate = s;
  }

  function changeVolume(v: number) {
    const el = videoRef.current;
    const next = Math.max(0, Math.min(1, v));
    setVolume(next);
    setMuted(next === 0);
    if (el) {
      el.volume = next;
      el.muted = next === 0;
    }
  }

  function toggleMute() {
    const el = videoRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setMuted(el.muted);
  }

  function toggleCaptions() {
    const next = !captionsOn;
    setCaptionsOn(next);
    try {
      localStorage.setItem(CC_KEY, next ? "1" : "0");
    } catch {
      // Not remembered; harmless.
    }
  }

  function toggleFullscreen() {
    const wrap = wrapRef.current;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.();
    } else if (wrap?.requestFullscreen) {
      void wrap.requestFullscreen().catch(() => {});
    } else {
      // iPhone Safari: only the video itself can go full screen.
      (videoRef.current as WebkitVideo | null)?.webkitEnterFullscreen?.();
    }
  }

  function togglePip() {
    const el = videoRef.current;
    if (!el) return;
    if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => {});
    else void el.requestPictureInPicture?.().catch(() => {});
  }

  function replay() {
    setFinished(false);
    seekTo(0);
    videoRef.current?.play().catch(() => {});
  }

  function completeChapter(index: number) {
    const c = chapters[index];
    if (!c) return;
    track("chapter_complete", { book: bookId, chapter: c.id, format: "watch" });
    if (book?.has_quiz && quickChecksEnabled()) setCheckpointChapter(c.id);
  }

  // Page-wide shortcuts (Space/K, J/L ±10 s, ←/→ ±5 s, F, M, C, [ ]).
  useEffect(() => {
    if (!nativeVideo) return;
    const onKey = (e: KeyboardEvent) => {
      const el = videoRef.current;
      if (!el || isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const onControl = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement;
      switch (e.key) {
        case " ":
          if (onControl) return;
          togglePlay();
          break;
        case "k":
          togglePlay();
          break;
        case "j":
          seekBy(-10);
          break;
        case "l":
          seekBy(10);
          break;
        case "ArrowLeft":
          seekBy(-5);
          break;
        case "ArrowRight":
          seekBy(5);
          break;
        case "f":
          toggleFullscreen();
          break;
        case "m":
          toggleMute();
          break;
        case "c":
          if (!captionsUrl) return;
          toggleCaptions();
          break;
        case "[":
          changeSpeed(SPEEDS[Math.max(0, SPEEDS.indexOf(speed) - 1)]);
          break;
        case "]":
          changeSpeed(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(speed) + 1)]);
          break;
        default:
          return;
      }
      e.preventDefault();
      wake();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const percent = duration > 0 ? Math.round((current / duration) * 100) : null;
  const left = duration > 0 ? timeLeftLabel(duration - current) : "";
  const poster = book?.cover_image ?? null;
  const fill = duration > 0 ? (current / duration) * 100 : 0;
  const chrome = chromeShown || !playing || menu !== null;
  const hoverChapter = hover ? chapters[chapterIndexAt(chapters, hover.t)] : undefined;
  const checkpoint = checkpointChapter !== null ? chapters.find((c) => c.id === checkpointChapter) : undefined;
  const pipSupported = typeof document !== "undefined" && "pictureInPictureEnabled" in document && document.pictureInPictureEnabled;
  const range = { "--track": "rgb(255 255 255 / 0.25)", "--fill-color": "#818cf8", "--fill": `${fill}%` } as CSSProperties;

  return (
    <section className="relative isolate overflow-hidden">
      {/* Ambient glow: the cover, blurred far behind the player. */}
      {poster && (
        <div
          className="absolute inset-x-0 top-0 -z-10 h-[70vh] scale-110 bg-cover bg-center opacity-40 blur-3xl"
          style={{ backgroundImage: `url(${JSON.stringify(poster)})` }}
          aria-hidden="true"
        />
      )}
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-zinc-950/30 via-zinc-950/80 to-zinc-950" aria-hidden="true" />

      <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href={`/books/${bookId}`} className="group inline-flex min-w-0 items-center gap-1.5 text-sm text-white/70 transition hover:text-white">
            <span className="transition-transform group-hover:-translate-x-0.5" aria-hidden="true">←</span>
            <span className="truncate">{book?.title ?? "Back"}</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <GoalChip tone="dark" />
            {book && <FormatSwitcher book={book} current="watch" live={percent} tone="dark" />}
          </div>
        </div>

        <div
          ref={wrapRef}
          onPointerMove={wake}
          onPointerLeave={() => playing && setChromeShown(false)}
          className={`anim-fade-up group/video relative mt-4 overflow-hidden bg-black shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)] ring-1 ring-white/10 ${fullscreen ? "flex items-center" : "rounded-2xl"} ${chrome ? "" : "cursor-none"}`}
        >
          {!ready ? (
            // Black panel: the (white-backed) logo loader would vanish here.
            <div className="flex aspect-video items-center justify-center text-zinc-400">
              <Spinner />
            </div>
          ) : ytEmbed ? (
            <iframe
              src={ytEmbed}
              title={book?.title ?? "Video"}
              className="aspect-video w-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          ) : (
            <>
              <video
                ref={videoRef}
                src={src ?? undefined}
                playsInline
                preload="metadata"
                poster={poster ?? undefined}
                className={`w-full bg-black ${fullscreen ? "h-full max-h-screen" : "aspect-video"}`}
                onPointerDown={(e) => {
                  lastPointer.current = e.pointerType;
                }}
                onClick={onVideoClick}
                onDoubleClick={() => {
                  // On touch a double tap skips instead (see onVideoClick).
                  if (lastPointer.current !== "touch") toggleFullscreen();
                }}
                {...mediaProps}
                onLoadedMetadata={(e) => {
                  setError(null); // metadata loaded fine — clear any earlier transient error
                  e.currentTarget.playbackRate = speed;
                  mediaProps.onLoadedMetadata(e);
                }}
                onTimeUpdate={(e) => {
                  const el = e.currentTarget;
                  setCurrent(el.currentTime);
                  mediaProps.onTimeUpdate(e);
                  // Active time and finished chapters count steady playback only.
                  const now = performance.now();
                  const prev = lastTick.current;
                  lastTick.current = { wall: now, t: el.currentTime };
                  const wall = prev ? (now - prev.wall) / 1000 : 0;
                  const moved = prev ? el.currentTime - prev.t : 0;
                  const steady = !el.paused && wall > 0 && wall < 3 && moved >= 0 && moved < wall * (el.playbackRate || 1) + 1.5;
                  if (steady) addActiveSeconds(bookId, wall);
                  const idx = chapterIndexAt(chapters, el.currentTime);
                  const before = chapterAt.current;
                  chapterAt.current = idx;
                  if (steady && before >= 0 && idx === before + 1) completeChapter(before);
                }}
                onCanPlay={() => setError(null)}
                onPlay={() => {
                  // One thing at a time: the video pauses the app-wide audiobook.
                  audio.pause();
                  setPlaying(true);
                  setFinished(false);
                  setResumeDismissed(true);
                  lastTick.current = null;
                  wake();
                }}
                onPlaying={() => {
                  setError(null);
                  if (!started.current) {
                    started.current = true;
                    track("watch_start", { book: bookId, offline: local });
                  }
                }}
                onPause={() => {
                  setPlaying(false);
                  lastTick.current = null;
                  mediaProps.onPause();
                }}
                onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
                onEnded={() => {
                  setPlaying(false);
                  if (chapters.length > 0 && chapterAt.current === chapters.length - 1) completeChapter(chapters.length - 1);
                  setFinished(true);
                  track("watch_complete", { book: bookId });
                  if (document.fullscreenElement) void document.exitFullscreen?.();
                  mediaProps.onEnded();
                }}
                onError={(e) => {
                  // A broken offline copy (evicted, corrupt): stream it instead.
                  if (local) {
                    fallbackToNetwork();
                    return;
                  }
                  // MediaError.code: 1 aborted, 2 network, 3 decode, 4 source not supported.
                  const el = e.currentTarget;
                  const code = el.error?.code;
                  // Shown on the page below; a warning keeps the dev overlay for real crashes.
                  console.warn("Video failed to load", el.currentSrc, el.error);
                  if (code === 3) {
                    // The bytes arrived but this browser can't decode them (e.g. an odd frame
                    // size). A fresh ticket fetches the same file, so retrying can't help.
                    setPlaying(false);
                    setError(
                      `This browser couldn't decode the video at ${clock(el.currentTime)}. Try skipping ahead or another browser; if it keeps happening, the file needs re-encoding to MP4 (H.264) with an even width and height.`
                    );
                    return;
                  }
                  void renew(el).then((retried) => {
                    if (retried) return;
                    setError(
                      code === 2
                        ? `Playback was interrupted (media error ${code}). Reload the page to continue.`
                        : `Could not load video${code ? ` (media error ${code})` : ""}. Make sure you own this book and a video was uploaded in a web-friendly format (MP4/H.264).`
                    );
                  });
                }}
              >
                {captionsUrl && <track kind="captions" src={captionsUrl} srcLang="en" label="English" default={captionsOn} />}
              </video>

              {seekFlash && (
                <div
                  key={seekFlash.id}
                  className={`anim-pop pointer-events-none absolute top-1/2 z-10 flex h-20 w-20 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-sm font-bold text-white backdrop-blur ${
                    seekFlash.side === "forward" ? "right-[12%]" : "left-[12%]"
                  }`}
                  aria-hidden="true"
                >
                  {seekFlash.side === "forward" ? "+10s" : "−10s"}
                </div>
              )}

              {/* Big centre play button before the first play / while paused */}
              {!playing && !finished && (
                <button
                  onClick={togglePlay}
                  className="anim-pop absolute left-1/2 top-1/2 flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-zinc-950 shadow-2xl transition hover:scale-105 active:scale-95"
                  aria-label="Play"
                >
                  <svg viewBox="0 0 24 24" className="ml-1 h-9 w-9" fill="currentColor" aria-hidden="true">
                    <path d="M8 5.5v13a1 1 0 001.5.86l10.5-6.5a1 1 0 000-1.72L9.5 4.64A1 1 0 008 5.5z" />
                  </svg>
                </button>
              )}

              {/* Custom control bar */}
              <div
                className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-3 pb-2 pt-10 text-white transition-opacity duration-300 sm:px-4 ${chrome ? "opacity-100" : "pointer-events-none opacity-0"}`}
              >
                {chapter && (
                  <p key={chapter.id} className="reader-fade-in mb-1 truncate text-xs text-white/75">
                    Chapter {chapter.index + 1} of {chapters.length} · {chapter.title}
                  </p>
                )}
                <div
                  className="relative"
                  onPointerMove={(e) => {
                    if (!(duration > 0)) return;
                    const r = e.currentTarget.getBoundingClientRect();
                    const pct = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
                    setHover({ pct: pct * 100, t: pct * duration });
                  }}
                  onPointerLeave={() => setHover(null)}
                >
                  <input
                    type="range"
                    min={0}
                    max={duration || 0}
                    step={0.1}
                    value={current}
                    disabled={!duration}
                    onChange={(e) => seekTo(Number(e.target.value))}
                    aria-label="Seek"
                    aria-valuetext={`${clock(current)} of ${clock(duration)}`}
                    className="reader-range w-full"
                    style={range}
                  />
                  <ChapterMarks chapters={chapters} duration={duration} />
                  {hover && (
                    <div
                      className="pointer-events-none absolute bottom-full mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-white px-2 py-1 text-center text-xs font-semibold text-zinc-900 shadow-lg"
                      style={{ left: `clamp(3rem, ${hover.pct}%, calc(100% - 3rem))` }}
                    >
                      <span className="tabular-nums">{clock(hover.t)}</span>
                      {hoverChapter && <span className="block max-w-[12rem] truncate font-normal text-zinc-500">{hoverChapter.title}</span>}
                    </div>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-1 sm:gap-2">
                  <CtrlButton onClick={togglePlay} label={playing ? "Pause (K)" : "Play (K)"}>
                    <svg key={playing ? "pause" : "play"} viewBox="0 0 24 24" className="anim-pop h-5 w-5" fill="currentColor" aria-hidden="true">
                      {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5.5v13a1 1 0 001.5.86l10.5-6.5a1 1 0 000-1.72L9.5 4.64A1 1 0 008 5.5z" />}
                    </svg>
                  </CtrlButton>
                  <CtrlButton onClick={() => seekBy(-10)} label="Back 10 seconds (J)">
                    <span className="text-[11px] font-bold">−10</span>
                  </CtrlButton>
                  <CtrlButton onClick={() => seekBy(10)} label="Forward 10 seconds (L)">
                    <span className="text-[11px] font-bold">+10</span>
                  </CtrlButton>
                  <div className="group/vol hidden items-center sm:flex">
                    <CtrlButton onClick={toggleMute} label={muted ? "Unmute (M)" : "Mute (M)"}>
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M11 5L6 9H3v6h3l5 4z" />
                        {muted || volume === 0 ? <path d="M22 9l-6 6M16 9l6 6" /> : <path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13" />}
                      </svg>
                    </CtrlButton>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={muted ? 0 : volume}
                      onChange={(e) => changeVolume(Number(e.target.value))}
                      aria-label="Volume"
                      className="reader-range w-0 opacity-0 transition-all duration-300 focus:w-20 focus:opacity-100 group-hover/vol:w-20 group-hover/vol:opacity-100"
                      style={{ "--track": "rgb(255 255 255 / 0.25)", "--fill-color": "#fff", "--fill": `${(muted ? 0 : volume) * 100}%` } as CSSProperties}
                    />
                  </div>
                  <span className="ml-1 text-xs tabular-nums text-white/80">
                    {clock(current)} <span className="text-white/45">/ {clock(duration)}</span>
                  </span>
                  <span className="flex-1" />
                  <div className="relative">
                    <CtrlButton onClick={() => setMenu(menu === "speed" ? null : "speed")} label="Playback speed ( [ and ] )" expanded={menu === "speed"}>
                      <span className="text-xs font-bold tabular-nums">{speed}×</span>
                    </CtrlButton>
                    {menu === "speed" && (
                      <>
                        <button className="fixed inset-0 z-40 cursor-default" aria-label="Close menu" tabIndex={-1} onClick={() => setMenu(null)} />
                        <div role="menu" aria-label="Playback speed" className="anim-pop absolute bottom-full right-0 z-50 mb-2 min-w-[7rem] rounded-xl bg-zinc-900/95 p-1 text-sm shadow-2xl ring-1 ring-white/10 backdrop-blur">
                          {SPEEDS.map((s) => (
                            <button
                              key={s}
                              role="menuitemradio"
                              aria-checked={s === speed}
                              onClick={() => changeSpeed(s)}
                              className={`block w-full rounded-lg px-3 py-1.5 text-left transition ${s === speed ? "bg-white text-zinc-900" : "hover:bg-white/10"}`}
                            >
                              {s === 1 ? "Normal" : `${s}×`}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                  {captionsUrl && (
                    <CtrlButton onClick={toggleCaptions} label={captionsOn ? "Hide captions (C)" : "Show captions (C)"} pressed={captionsOn}>
                      <span className={`rounded border px-1 text-[10px] font-bold ${captionsOn ? "border-white bg-white text-zinc-900" : "border-white/70"}`}>CC</span>
                    </CtrlButton>
                  )}
                  {pipSupported && (
                    <CtrlButton onClick={togglePip} label="Picture in picture">
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" aria-hidden="true">
                        <rect x="3" y="5" width="18" height="14" rx="2" />
                        <rect x="12" y="11" width="7" height="6" rx="1" fill="currentColor" />
                      </svg>
                    </CtrlButton>
                  )}
                  <CtrlButton onClick={toggleFullscreen} label={fullscreen ? "Exit full screen (F)" : "Full screen (F)"}>
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {fullscreen ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
                    </svg>
                  </CtrlButton>
                </div>
              </div>
            </>
          )}

          {showResume && (
            <div className="anim-fade-up absolute left-3 top-3 z-10 flex items-center gap-2 rounded-full bg-black/70 py-1 pl-3.5 pr-1 text-sm text-white ring-1 ring-white/15 backdrop-blur">
              <span>
                Resumed at <b className="tabular-nums">{clock(savedPosition)}</b>
              </span>
              <button
                onClick={() => {
                  seekTo(0);
                  setResumeDismissed(true);
                }}
                className="min-h-8 rounded-full bg-white/15 px-3 text-xs font-medium transition hover:bg-white/25"
              >
                Start over
              </button>
            </div>
          )}

          {finished && book && <FinishCard book={book} finished="watch" onReplay={replay} onClose={() => setFinished(false)} />}
        </div>

        {/* Progress through the video, under the player */}
        {percent !== null && (
          <div className="mt-3 flex items-center gap-3 text-xs text-white/50">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-indigo-400 transition-[width] duration-500" style={{ width: `${percent}%` }} />
            </div>
            <span className="tabular-nums">
              {percent}% watched{left && ` · ${left}`}
            </span>
            {syncFails >= 2 && (
              <span role="status" className="rounded-full bg-amber-400/15 px-2 py-0.5 font-medium text-amber-200 ring-1 ring-amber-400/30">
                Not synced, retrying…
              </span>
            )}
          </div>
        )}

        {(error || srcError) && (
          <p role="alert" className="mt-3 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300 ring-1 ring-red-500/30">
            {error || srcError}
          </p>
        )}

        {checkpoint && (
          <div className="mt-5">
            <CheckpointCard
              bookId={bookId}
              chapterId={checkpoint.id}
              chapterTitle={checkpoint.title}
              format="watch"
              onClose={() => setCheckpointChapter(null)}
              tone="dark"
            />
          </div>
        )}

        <div className="mt-6 grid gap-6 md:grid-cols-[1fr_280px]">
          <div className="anim-fade-up min-w-0" style={{ animationDelay: "120ms" }}>
            <h1 className="text-2xl font-bold text-white">{book?.title}</h1>
            <p className="mt-0.5 text-sm text-white/55">{book?.author_name}</p>
            {book?.description && (
              <div className="mt-4 rounded-2xl bg-white/5 p-4 text-sm leading-relaxed text-white/75 ring-1 ring-white/10">
                <p className={`whitespace-pre-line ${moreText ? "" : "line-clamp-3"}`}>{book.description}</p>
                {book.description.length > 220 && (
                  <button onClick={() => setMoreText((m) => !m)} className="mt-2 text-xs font-semibold text-white hover:underline">
                    {moreText ? "Show less" : "Show more"}
                  </button>
                )}
              </div>
            )}

            {nativeVideo && book && (
              <div className="mt-5 rounded-2xl bg-white/5 p-2 ring-1 ring-white/10 sm:p-3">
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
                        seekTo(c.start);
                        videoRef.current?.play().catch(() => {});
                      }}
                      quickChecks={!!book?.has_quiz}
                    />
                  ) : (
                    <MomentsPanel bookId={bookId} medium="video" position={current} format={clock} onSeek={seekTo} suggestLabel={chapter?.title} />
                  )}
                </div>
              </div>
            )}

            {nativeVideo && (
              <p className="mt-4 hidden text-xs text-white/40 md:block">
                Shortcuts: <b className="text-white/60">Space</b> play · <b className="text-white/60">J / L</b> 10 s · <b className="text-white/60">F</b> full screen · <b className="text-white/60">M</b> mute
                {captionsUrl && (
                  <>
                    {" "}· <b className="text-white/60">C</b> captions
                  </>
                )}
              </p>
            )}
          </div>

          {book && (book.has_quiz || book.has_pdf || book.has_audio) && (
            <aside className="anim-fade-up space-y-2" style={{ animationDelay: "200ms" }}>
              <p className="text-xs font-semibold uppercase tracking-widest text-white/40">Go deeper</p>
              {book.has_quiz && (
                <Link href={`/books/${book.id}/quiz`} className="group flex items-center gap-3 rounded-2xl bg-indigo-500/15 p-3 ring-1 ring-indigo-400/30 transition hover:-translate-y-0.5 hover:bg-indigo-500/25">
                  <span className="text-xl" aria-hidden="true">🧠</span>
                  <span className="text-sm">
                    <span className="block font-semibold text-white">Take the quiz</span>
                    <span className="text-white/55">Earn a certificate</span>
                  </span>
                  <span className="ml-auto text-white/50 transition-transform group-hover:translate-x-0.5" aria-hidden="true">→</span>
                </Link>
              )}
              {book.has_pdf && (
                <Link href={`/read/${book.id}`} className="group flex items-center gap-3 rounded-2xl bg-white/5 p-3 ring-1 ring-white/10 transition hover:-translate-y-0.5 hover:bg-white/10">
                  <span className="text-xl" aria-hidden="true">📖</span>
                  <span className="text-sm">
                    <span className="block font-semibold text-white">Read the book</span>
                    <span className="text-white/55">{book.page_count ? `${book.page_count} pages` : "The full text"}</span>
                  </span>
                  <span className="ml-auto text-white/50 transition-transform group-hover:translate-x-0.5" aria-hidden="true">→</span>
                </Link>
              )}
              {book.has_audio && (
                <Link href={`/listen/${book.id}`} className="group flex items-center gap-3 rounded-2xl bg-white/5 p-3 ring-1 ring-white/10 transition hover:-translate-y-0.5 hover:bg-white/10">
                  <span className="text-xl" aria-hidden="true">🎧</span>
                  <span className="text-sm">
                    <span className="block font-semibold text-white">Listen on the go</span>
                    <span className="text-white/55">Picks up where you stop</span>
                  </span>
                  <span className="ml-auto text-white/50 transition-transform group-hover:translate-x-0.5" aria-hidden="true">→</span>
                </Link>
              )}
            </aside>
          )}
        </div>
      </div>
    </section>
  );
}

function CtrlButton({
  children,
  label,
  onClick,
  pressed,
  expanded,
}: {
  children: React.ReactNode;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  expanded?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      className="inline-flex h-11 min-w-11 items-center justify-center rounded-full px-1.5 sm:h-9 sm:min-w-9 text-white/90 transition hover:bg-white/15 hover:text-white active:scale-90"
    >
      {children}
    </button>
  );
}
