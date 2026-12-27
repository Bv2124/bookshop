"use client";

import { useEffect, useId, useRef, useState } from "react";
import { previewUrl } from "@/lib/api";
import { track } from "@/lib/analytics";
import { useAuth } from "@/lib/auth";
import { recordPreview } from "@/lib/guestShelf";
import { clock, previewLimit } from "@/lib/previews";
import type { Book, PreviewKind } from "@/lib/types";
import { thumbOf } from "@/components/BookCover";
import { useAudio } from "@/components/media/AudioProvider";

// Only one preview plays at a time: starting one tells the others to stop.
const PLAY_EVENT = "vaasi:preview-play";

type PreviewBook = Pick<
  Book,
  "id" | "title" | "price" | "cover_image" | "audio_duration" | "video_duration"
> &
  Partial<Pick<Book, "cover_thumb" | "author_name">>;

/**
 * A free ~30-second audio or video clip, played in place with no account. The
 * server only sends the opening of the file (store/previews.py) and this player
 * stops itself at the same point, then shows `endSlot` (the "get the whole thing"
 * prompt). Custom controls only: native ones would offer to seek past the clip.
 */
export default function PreviewPlayer({
  book,
  kind,
  compact = false,
  endSlot,
  onPlay,
  className = "",
}: {
  book: PreviewBook;
  kind: PreviewKind;
  /** A single-row player for small cards. */
  compact?: boolean;
  /** Shown when the clip has finished. */
  endSlot?: React.ReactNode;
  onPlay?: () => void;
  className?: string;
}) {
  const id = useId();
  const { user } = useAuth();
  const audioEngine = useAudio();
  const mediaRef = useRef<HTMLAudioElement & HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [time, setTime] = useState(0);
  const [ended, setEnded] = useState(false);
  const [failed, setFailed] = useState(false);
  const counted = useRef(false);
  const limit = previewLimit(book, kind);
  const label = kind === "audio" ? "listen" : "watch";

  useEffect(() => {
    function onOther(e: Event) {
      if ((e as CustomEvent<string>).detail !== id) mediaRef.current?.pause();
    }
    window.addEventListener(PLAY_EVENT, onOther);
    return () => window.removeEventListener(PLAY_EVENT, onOther);
  }, [id]);

  async function toggle() {
    const el = mediaRef.current;
    if (!el || failed) return;
    if (!el.paused) {
      el.pause();
      return;
    }
    if (ended || el.currentTime >= limit) {
      el.currentTime = 0;
      setEnded(false);
    }
    window.dispatchEvent(new CustomEvent(PLAY_EVENT, { detail: id }));
    audioEngine.pause(); // don't talk over an audiobook already playing
    setLoading(true);
    try {
      await el.play();
      if (!counted.current) {
        counted.current = true;
        track("preview_play", { book: book.id, kind });
        if (!user) recordPreview(book, label);
        onPlay?.();
      }
    } catch {
      setLoading(false);
      setFailed(true);
    }
  }

  function onTimeUpdate() {
    const el = mediaRef.current;
    if (!el) return;
    setTime(Math.min(el.currentTime, limit));
    if (el.currentTime >= limit) {
      el.pause();
      setEnded(true);
    }
  }

  const pct = limit > 0 ? Math.min(100, (time / limit) * 100) : 0;
  const mediaEvents = {
    onPlay: () => setPlaying(true),
    onPlaying: () => setLoading(false),
    onWaiting: () => setLoading(true),
    onPause: () => {
      setPlaying(false);
      setLoading(false);
    },
    onTimeUpdate,
    // The data ran out a moment before the limit: that is the end of the clip too.
    onEnded: () => setEnded(true),
    onError: () => {
      setFailed(true);
      setPlaying(false);
      setLoading(false);
    },
  };
  const playLabel = playing ? `Pause preview of ${book.title}` : `Play a ${limit}-second preview of ${book.title}`;

  if (limit <= 0) return null;

  const button = (big: boolean) => (
    <button
      type="button"
      onClick={toggle}
      disabled={failed}
      aria-label={playLabel}
      aria-pressed={playing}
      className={`relative flex shrink-0 items-center justify-center rounded-full font-bold shadow-lg transition-transform hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 ${
        big ? "h-14 w-14 bg-white/90 text-xl text-zinc-900" : "h-10 w-10 bg-violet-600 text-sm text-white"
      }`}
    >
      {!playing && !ended && !failed && (
        <span aria-hidden className={`anim-ping absolute inset-0 rounded-full ${big ? "bg-white" : "bg-violet-500"}`} />
      )}
      <span aria-hidden className="relative">
        {loading ? (
          <span className="block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : playing ? (
          "❚❚"
        ) : ended ? (
          "↺"
        ) : (
          "▶"
        )}
      </span>
    </button>
  );

  const bar = (
    <div
      className="h-1.5 overflow-hidden rounded-full bg-zinc-900/10 dark:bg-white/15"
      role="progressbar"
      aria-label="Preview progress"
      aria-valuemin={0}
      aria-valuemax={limit}
      aria-valuenow={Math.round(time)}
    >
      <div className="h-full rounded-full bg-violet-600 transition-[width] duration-300 ease-linear dark:bg-emerald-400" style={{ width: `${pct}%` }} />
    </div>
  );

  if (kind === "audio") {
    return (
      <div className={className}>
        <audio ref={mediaRef} src={previewUrl(book.id, "audio")} preload="none" {...mediaEvents} />
        <div className={`flex items-center gap-3 ${compact ? "" : "rounded-xl bg-zinc-900/5 p-3 dark:bg-white/10"}`}>
          {button(false)}
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex justify-between text-[11px] font-medium tabular-nums text-zinc-600 dark:text-zinc-300">
              <span>{failed ? "Preview unavailable" : ended ? "Preview finished" : `${limit}-sec free listen`}</span>
              <span>
                {clock(time)} / {clock(limit)}
              </span>
            </div>
            {bar}
          </div>
        </div>
        {ended && endSlot && <div className="anim-fade-up mt-2">{endSlot}</div>}
      </div>
    );
  }

  const poster = thumbOf(book as Book) ?? undefined;
  return (
    <div className={className}>
      <div className="relative aspect-video overflow-hidden rounded-xl bg-zinc-950 ring-1 ring-black/10">
        <video
          ref={mediaRef}
          src={previewUrl(book.id, "video")}
          poster={poster}
          preload="none"
          playsInline
          onClick={toggle}
          className="h-full w-full cursor-pointer object-cover"
          {...mediaEvents}
        />
        {!playing && (
          <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-black/30" />
        )}
        <div className={`absolute inset-0 flex items-center justify-center transition-opacity ${playing && !loading ? "opacity-0 hover:opacity-100 focus-within:opacity-100" : ""}`}>
          {button(true)}
        </div>
        <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
          {failed ? "Preview unavailable" : ended ? "Preview finished" : `${limit}-sec free clip`}
        </span>
        <div className="pointer-events-none absolute inset-x-2 bottom-2">
          {bar}
          <p className="mt-1 text-right text-[10px] tabular-nums text-white/85">
            {clock(time)} / {clock(limit)}
          </p>
        </div>
      </div>
      {ended && endSlot && <div className="anim-fade-up mt-2">{endSlot}</div>}
    </div>
  );
}
