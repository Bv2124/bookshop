"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { getBook, getProgress, saveProgress } from "@/lib/api";
import { useMediaSrc } from "@/lib/useMediaSrc";
import type { Book } from "@/lib/types";
import { youtubeEmbedUrl } from "@/lib/youtube";
import { Spinner } from "./ui";

export default function VideoPlayer({ bookId }: { bookId: number }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [book, setBook] = useState<Book | null>(null);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resumeAt = useRef(0);
  const seekedToResume = useRef(false);

  // YouTube links play in an embedded iframe; external (CDN) videos play
  // directly; uploaded/private videos stream through the ticketed endpoint.
  const ytEmbed = youtubeEmbedUrl(book?.video_url);
  const isExternal = Boolean(book?.video_url);
  // Only mint a ticket for uploaded files — an external URL needs no credential.
  // Gated on `ready` so we don't request one before we know which case this is.
  const { src: ticketedSrc, error: srcError } = useMediaSrc(
    bookId,
    "video",
    ready && !isExternal
  );
  const src = isExternal ? book?.video_url : ticketedSrc;

  useEffect(() => {
    getBook(bookId)
      .then(setBook)
      .catch(() => {})
      .finally(() => setReady(true));
    getProgress(bookId)
      .then((p) => {
        resumeAt.current = p.video_position || 0;
      })
      .catch(() => {});
  }, [bookId]);

  // Debounced progress save as playback advances.
  useEffect(() => {
    if (!ready || duration === 0) return;
    const percent = Math.round((current / duration) * 100);
    const t = setTimeout(() => {
      saveProgress(bookId, { video_position: current, percent }).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [current, duration, ready, bookId]);

  const onLoadedMetadata = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    setError(null); // metadata loaded fine — clear any earlier transient error
    setDuration(el.duration);
    if (!seekedToResume.current && resumeAt.current > 0 && resumeAt.current < el.duration) {
      el.currentTime = resumeAt.current;
      seekedToResume.current = true;
    }
  }, []);

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <Link href={`/books/${bookId}`} className="text-sm text-zinc-400 hover:text-white">
        ← {book?.title ?? "Back"}
      </Link>

      <div className="mt-3 overflow-hidden rounded-2xl bg-black shadow-2xl ring-1 ring-white/10">
        {!ready ? (
          <div className="flex justify-center py-32 text-zinc-400">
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
          <video
            ref={videoRef}
            src={src ?? undefined}
            controls
            playsInline
            preload="metadata"
            poster={book?.cover_image ?? undefined}
            className="aspect-video w-full bg-black"
            onLoadedMetadata={onLoadedMetadata}
            onCanPlay={() => setError(null)}
            onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
            onError={() =>
              setError(
                "Could not load video. Make sure you own this book and a video was uploaded in a web-friendly format (MP4/H.264)."
              )
            }
          >
            <track kind="captions" />
          </video>
        )}
      </div>

      {(error || srcError) && (
        <p className="mt-3 rounded bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {error || srcError}
        </p>
      )}

      <div className="mt-4">
        <h1 className="text-xl font-bold text-white">{book?.title}</h1>
        <p className="text-sm text-zinc-400">{book?.author_name}</p>
      </div>
    </div>
  );
}
