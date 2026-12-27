"use client";

import { useEffect } from "react";
import type { RefObject } from "react";

/**
 * Lock-screen, notification and headphone controls (Media Session API) for an
 * <audio>/<video>: the cover and title show on the phone's lock screen and the
 * hardware play/pause and skip buttons work, so a listener never has to unlock
 * and find the tab. A no-op where the API is missing.
 */
export function useMediaSession(
  mediaRef: RefObject<HTMLMediaElement | null>,
  {
    enabled,
    title,
    artist,
    artwork,
    skipBack = 15,
    skipForward = 30,
  }: {
    enabled: boolean;
    title?: string;
    artist?: string;
    artwork?: string | null;
    skipBack?: number;
    skipForward?: number;
  }
) {
  useEffect(() => {
    const el = mediaRef.current;
    if (!enabled || !el || typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    session.metadata = new MediaMetadata({
      title: title ?? "",
      artist: artist ?? "",
      album: "Vaasi",
      artwork: artwork ? [{ src: artwork, sizes: "512x512" }] : [],
    });

    const seekBy = (delta: number) => {
      const end = Number.isFinite(el.duration) ? el.duration : Infinity;
      el.currentTime = Math.max(0, Math.min(el.currentTime + delta, end));
    };
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ["play", () => void el.play().catch(() => {})],
      ["pause", () => el.pause()],
      ["seekbackward", (d) => seekBy(-(d.seekOffset ?? skipBack))],
      ["seekforward", (d) => seekBy(d.seekOffset ?? skipForward)],
      ["seekto", (d) => {
        if (d.seekTime != null) el.currentTime = d.seekTime;
      }],
    ];
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // This browser doesn't support that action.
      }
    }

    // Keeps the lock-screen scrubber in step.
    const syncPosition = () => {
      if (!Number.isFinite(el.duration) || el.duration <= 0) return;
      try {
        session.setPositionState({
          duration: el.duration,
          playbackRate: el.playbackRate || 1,
          position: Math.min(el.currentTime, el.duration),
        });
      } catch {
        // Older implementations reject some states; the scrubber just isn't shown.
      }
    };
    const syncState = () => {
      session.playbackState = el.paused ? "paused" : "playing";
      syncPosition();
    };
    const events = ["loadedmetadata", "ratechange", "seeked", "play", "pause"] as const;
    events.forEach((e) => el.addEventListener(e, syncState));
    syncState();

    return () => {
      events.forEach((e) => el.removeEventListener(e, syncState));
      for (const [action] of handlers) {
        try {
          session.setActionHandler(action, null);
        } catch {
          // ignore
        }
      }
      session.metadata = null;
      session.playbackState = "none";
    };
  }, [mediaRef, enabled, title, artist, artwork, skipBack, skipForward]);
}
