"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { getBook, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { track } from "@/lib/analytics";
import { useMediaSrc } from "@/lib/useMediaSrc";
import type { Book } from "@/lib/types";
import { useMediaProgress } from "@/lib/useMediaProgress";
import BookCover from "./BookCover";
import { PageLoader } from "./ui";

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

function fmt(seconds: number): string {
  if (!isFinite(seconds)) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export default function AudioPlayer({ bookId }: { bookId: number }) {
  const {
    mediaRef: audioRef,
    duration,
    progressLoaded: ready,
    mediaProps,
  } = useMediaProgress<HTMLAudioElement>({ bookId, field: "audio_position" });
  // Cached by the book page, so the title and cover are usually there at once.
  const { data: book } = useApiData<Book>(paths.book(bookId), () => getBook(bookId));
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState<string | null>(null);

  // Short-lived signed ticket rather than the account token (see useMediaSrc).
  // A copy saved for offline use is played from the device when there is one.
  const { src, error: srcError, local, fallbackToNetwork, renew } =
    useMediaSrc(bookId, "audio");

  const started = useRef(false);

  function togglePlay() {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  }

  function skip(delta: number) {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, Math.min(el.currentTime + delta, duration));
  }

  function seekTo(value: number) {
    const el = audioRef.current;
    if (el) el.currentTime = value;
  }

  function changeSpeed(s: number) {
    setSpeed(s);
    if (audioRef.current) audioRef.current.playbackRate = s;
  }

  return (
    <div className="mx-auto max-w-md">
      <Link href={`/books/${bookId}`} className="text-sm text-zinc-500 dark:text-zinc-400 hover:underline">
        ← {book?.title ?? "Back"}
      </Link>

      <div className="mt-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-sm">
        {!ready ? (
          <PageLoader />
        ) : (
          <>
            <BookCover
              src={book?.cover_image ?? null}
              title={book?.title ?? "Audiobook"}
              className="mx-auto aspect-square w-48 rounded-xl shadow-md"
            />
            <h1 className="mt-4 text-center text-lg font-bold text-zinc-900 dark:text-zinc-100">
              {book?.title}
            </h1>
            <p className="text-center text-sm text-zinc-500 dark:text-zinc-400">{book?.author_name}</p>

            {(error || srcError) && (
              <p className="mt-3 rounded bg-red-50 px-3 py-2 text-center text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
                {error || srcError}
              </p>
            )}

            {/* Seek bar */}
            <input
              type="range"
              min={0}
              max={duration || 0}
              value={current}
              step={1}
              onChange={(e) => seekTo(Number(e.target.value))}
              aria-label="Seek"
              aria-valuetext={`${fmt(current)} of ${fmt(duration)}`}
              className="mt-6 w-full accent-zinc-900 dark:accent-zinc-100"
            />
            <div className="flex justify-between text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
              <span>{fmt(current)}</span>
              <span>{fmt(duration)}</span>
            </div>

            {/* Transport controls */}
            <div className="mt-4 flex items-center justify-center gap-6">
              <button
                type="button"
                onClick={() => skip(-15)}
                className="text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                title="Back 15s"
                aria-label="Back 15 seconds"
              >
                <span aria-hidden="true">⏪ 15</span>
              </button>
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? "Pause" : "Play"}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-zinc-900 text-2xl text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
              >
                <span aria-hidden="true">{playing ? "⏸" : "▶"}</span>
              </button>
              <button
                type="button"
                onClick={() => skip(30)}
                className="text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                title="Forward 30s"
                aria-label="Forward 30 seconds"
              >
                <span aria-hidden="true">30 ⏩</span>
              </button>
            </div>

            {/* Speed */}
            <div className="mt-5 flex items-center justify-center gap-2 text-sm">
              <span className="text-zinc-500 dark:text-zinc-400">Speed:</span>
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => changeSpeed(s)}
                  aria-pressed={speed === s}
                  aria-label={`Playback speed ${s}×`}
                  className={`rounded px-2 py-0.5 ${
                    speed === s
                      ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                      : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  }`}
                >
                  {s}×
                </button>
              ))}
            </div>
          </>
        )}

        <audio
          ref={audioRef}
          src={src ?? undefined}
          preload="metadata"
          {...mediaProps}
          onTimeUpdate={(e) => {
            setCurrent(e.currentTarget.currentTime);
            mediaProps.onTimeUpdate(e);
          }}
          onPlay={() => {
            setPlaying(true);
            if (!started.current) {
              started.current = true;
              track("listen_start", { book: bookId, offline: local });
            }
          }}
          onPause={() => {
            setPlaying(false);
            mediaProps.onPause();
          }}
          onError={(e) => {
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
      </div>
    </div>
  );
}
