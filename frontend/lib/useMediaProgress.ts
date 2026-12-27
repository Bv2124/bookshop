"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SyntheticEvent } from "react";
import { getProgress, saveProgress, saveProgressKeepalive } from "./api";
import type { Progress } from "./types";

export type MediaProgressField = "audio_position" | "video_position";

type MediaProgressUpdate = Partial<Pick<Progress, MediaProgressField | "percent">>;

/** Save at most once per this many seconds of playback while playing. */
const SAVE_EVERY_SECONDS = 10;

/**
 * The PUT body for a position, or null when it can't be expressed (unknown or
 * zero duration — e.g. metadata not loaded yet or a live stream). The API
 * rejects percent outside 0..100, so everything is clamped.
 */
export function progressPayload(
  field: MediaProgressField,
  position: number,
  duration: number
): MediaProgressUpdate | null {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position)) {
    return null;
  }
  const pos = Math.min(Math.max(position, 0), duration);
  const percent = Math.min(100, Math.max(0, Math.round((pos / duration) * 100)));
  return { [field]: pos, percent } as MediaProgressUpdate;
}

/**
 * Loads the saved position for a book's audio/video, seeks to it once the
 * media's metadata is known, and keeps it saved while the user plays:
 * throttled every ~10 s of playback, immediately on pause/ended, and with a
 * keepalive request when the page is hidden or unloaded.
 *
 * Attach ``mediaRef`` and spread ``mediaProps`` (or call its handlers from
 * your own) on the <audio>/<video> element.
 */
export function useMediaProgress<T extends HTMLMediaElement = HTMLMediaElement>({
  bookId,
  field,
  enabled = true,
}: {
  bookId: number;
  field: MediaProgressField;
  /** False while there is no book yet (the app-wide audio player starts empty). */
  enabled?: boolean;
}) {
  const mediaRef = useRef<T>(null);
  // Keyed by book so a stale response never counts as "loaded" for another.
  const [loaded, setLoaded] = useState<{ bookId: number; position: number } | null>(null);
  // Keyed by book, so switching books never resumes against the old length.
  const [durationOf, setDurationOf] = useState<{ bookId: number; value: number }>({ bookId, value: 0 });
  const duration = durationOf.bookId === bookId ? durationOf.value : 0;

  // Nothing is saved until the resume seek has been decided — otherwise an
  // early timeupdate at 0 could overwrite the saved position.
  const resumeHandled = useRef(false);
  const lastSavedPosition = useRef(0);
  const dirty = useRef(false);
  // Last known position, for the final save after the element is detached.
  const latest = useRef({ position: 0, duration: 0 });
  // Consecutive failed saves (the UI shows "Not synced, retrying" from 2).
  const [syncFails, setSyncFails] = useState(0);
  const [retryTick, setRetryTick] = useState(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(retryTimer.current), []);

  useEffect(() => {
    let cancelled = false;
    resumeHandled.current = false;
    dirty.current = false;
    lastSavedPosition.current = 0;
    latest.current = { position: 0, duration: 0 };
    if (!enabled) return;
    getProgress(bookId)
      .then((p) => p[field] || 0)
      .catch(() => 0)
      .then((position) => {
        if (!cancelled) setLoaded({ bookId, position });
      });
    return () => {
      cancelled = true;
    };
  }, [bookId, field, enabled]);

  const progressLoaded = loaded?.bookId === bookId;
  const resumeAt = progressLoaded ? loaded.position : 0;

  // Resume once BOTH the saved position and the metadata are in, whichever
  // arrives last (a cached file can load before the progress request returns).
  useEffect(() => {
    if (!progressLoaded || !(duration > 0) || resumeHandled.current) return;
    resumeHandled.current = true;
    const el = mediaRef.current;
    if (el && resumeAt > 0 && resumeAt < duration) el.currentTime = resumeAt;
    lastSavedPosition.current = el ? el.currentTime : resumeAt;
  }, [progressLoaded, resumeAt, duration]);

  const flush = useCallback(
    (mode: "request" | "keepalive") => {
      if (!resumeHandled.current || !dirty.current) return;
      // An element that has moved on to another source (readyState back to
      // HAVE_NOTHING, currentTime reset to 0) no longer knows where this book
      // was: use the last position it reported instead.
      const live = mediaRef.current;
      const el = live && live.readyState > 0 ? live : null;
      const position = el ? el.currentTime : latest.current.position;
      const total =
        el && Number.isFinite(el.duration) && el.duration > 0
          ? el.duration
          : latest.current.duration;
      const data = progressPayload(field, position, total);
      if (!data) return;
      dirty.current = false;
      lastSavedPosition.current = position;
      if (mode === "keepalive") {
        saveProgressKeepalive(bookId, data);
        return;
      }
      saveProgress(bookId, data)
        .then(() => setSyncFails(0))
        .catch(() => {
          // Not silent: count it, keep the position dirty, and try again soon
          // (playback also retries on its next 10-second save).
          dirty.current = true;
          setSyncFails((n) => n + 1);
          clearTimeout(retryTimer.current);
          retryTimer.current = setTimeout(() => setRetryTick((n) => n + 1), 10_000);
        });
    },
    [bookId, field]
  );
  // A failed save tries again after a pause, even while playback is paused.
  useEffect(() => {
    if (retryTick > 0) flush("request");
  }, [retryTick, flush]);

  // Last-chance saves: tab hidden/closed, and leaving the page in-app.
  useEffect(() => {
    const onHide = () => flush("keepalive");
    const onVisibility = () => {
      if (document.visibilityState === "hidden") onHide();
    };
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
      onHide();
    };
  }, [flush]);

  const onLoadedMetadata = useCallback(
    (e: SyntheticEvent<HTMLMediaElement>) => {
      setDurationOf({ bookId, value: e.currentTarget.duration });
    },
    [bookId]
  );

  const onTimeUpdate = useCallback(
    (e: SyntheticEvent<HTMLMediaElement>) => {
      const el = e.currentTarget;
      latest.current = { position: el.currentTime, duration: el.duration };
      if (!resumeHandled.current) return;
      dirty.current = true;
      if (
        !el.paused &&
        Math.abs(el.currentTime - lastSavedPosition.current) >= SAVE_EVERY_SECONDS
      ) {
        flush("request");
      }
    },
    [flush]
  );

  const onPauseOrEnded = useCallback(() => flush("request"), [flush]);

  return {
    mediaRef,
    /** Media duration in seconds (0 until metadata loads). */
    duration,
    /** True once the saved-position request has finished (even if it failed). */
    progressLoaded,
    /** Where the listener left off last time (seconds; 0 = from the start). */
    savedPosition: resumeAt,
    /** Consecutive failed position saves (0 once one succeeds). */
    syncFails,
    mediaProps: {
      onLoadedMetadata,
      onDurationChange: onLoadedMetadata,
      onTimeUpdate,
      onPause: onPauseOrEnded,
      onEnded: onPauseOrEnded,
    },
  };
}
