"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  getBook,
  getProgress,
  saveProgress,
} from "@/lib/api";
import { useMediaSrc } from "@/lib/useMediaSrc";
import type { Book } from "@/lib/types";
import BookCover from "./BookCover";
import { Spinner } from "./ui";

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

function fmt(seconds: number): string {
  if (!isFinite(seconds)) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export default function AudioPlayer({ bookId }: { bookId: number }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [book, setBook] = useState<Book | null>(null);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resumeAt = useRef(0); // position to seek to once metadata loads
  const seekedToResume = useRef(false);

  // Short-lived signed ticket rather than the account token (see useMediaSrc).
  const { src, error: srcError } = useMediaSrc(bookId, "audio");

  useEffect(() => {
    getBook(bookId).then(setBook).catch(() => {});
    getProgress(bookId)
      .then((p) => {
        resumeAt.current = p.audio_position || 0;
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, [bookId]);

  // Debounced progress save as playback advances.
  useEffect(() => {
    if (!ready || duration === 0) return;
    const percent = Math.round((current / duration) * 100);
    const t = setTimeout(() => {
      saveProgress(bookId, { audio_position: current, percent }).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [current, duration, ready, bookId]);

  const onLoadedMetadata = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    setDuration(el.duration);
    if (!seekedToResume.current && resumeAt.current > 0 && resumeAt.current < el.duration) {
      el.currentTime = resumeAt.current;
      setCurrent(resumeAt.current);
      seekedToResume.current = true;
    }
  }, []);

  function togglePlay() {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) el.play();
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
          <div className="flex justify-center py-20 text-zinc-500 dark:text-zinc-400">
            <Spinner />
          </div>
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
              <p className="mt-3 rounded bg-red-50 px-3 py-2 text-center text-sm text-red-700">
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
              className="mt-6 w-full accent-zinc-900"
            />
            <div className="flex justify-between text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
              <span>{fmt(current)}</span>
              <span>{fmt(duration)}</span>
            </div>

            {/* Transport controls */}
            <div className="mt-4 flex items-center justify-center gap-6">
              <button onClick={() => skip(-15)} className="text-zinc-600 dark:text-zinc-400 hover:text-zinc-900" title="Back 15s">
                ⏪ 15
              </button>
              <button
                onClick={togglePlay}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-zinc-900 text-2xl text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
              >
                {playing ? "⏸" : "▶"}
              </button>
              <button onClick={() => skip(30)} className="text-zinc-600 dark:text-zinc-400 hover:text-zinc-900" title="Forward 30s">
                30 ⏩
              </button>
            </div>

            {/* Speed */}
            <div className="mt-5 flex items-center justify-center gap-2 text-sm">
              <span className="text-zinc-500 dark:text-zinc-400">Speed:</span>
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  onClick={() => changeSpeed(s)}
                  className={`rounded px-2 py-0.5 ${
                    speed === s ? "bg-zinc-900 text-white" : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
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
          onLoadedMetadata={onLoadedMetadata}
          onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onError={() => setError("Could not load audio. Make sure you own this book and an audiobook was uploaded.")}
        />
      </div>
    </div>
  );
}
