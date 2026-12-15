"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getBook } from "@/lib/api";
import { useMediaSrc } from "@/lib/useMediaSrc";
import type { Book } from "@/lib/types";
import { useMediaProgress } from "@/lib/useMediaProgress";
import { youtubeEmbedUrl } from "@/lib/youtube";
import { Spinner } from "./ui";

export default function VideoPlayer({ bookId }: { bookId: number }) {
  const { mediaRef: videoRef, mediaProps } = useMediaProgress<HTMLVideoElement>({
    bookId,
    field: "video_position",
  });
  const [book, setBook] = useState<Book | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // YouTube links play in an embedded iframe; external (CDN) videos play
  // directly; uploaded/private videos stream through the ticketed endpoint.
  // Progress is only tracked for the <video> paths: a plain YouTube embed
  // can't report its position to the page (that needs the IFrame Player API),
  // so imported YouTube videos never update video_position/percent.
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
  }, [bookId]);

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <Link href={`/books/${bookId}`} className="text-sm text-zinc-400 hover:text-white">
        ← {book?.title ?? "Back"}
      </Link>

      <div className="mt-3 overflow-hidden rounded-2xl bg-black shadow-2xl ring-1 ring-white/10">
        {!ready ? (
          // Black panel: the (white-backed) logo loader would vanish here.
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
            {...mediaProps}
            onLoadedMetadata={(e) => {
              setError(null); // metadata loaded fine — clear any earlier transient error
              mediaProps.onLoadedMetadata(e);
            }}
            onCanPlay={() => setError(null)}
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
