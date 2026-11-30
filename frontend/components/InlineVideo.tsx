"use client";

import { useState } from "react";
import { mediaUrl } from "@/lib/api";
import { youtubeEmbedUrl } from "@/lib/youtube";

/**
 * A compact inline video player for the book detail page (owners only).
 * YouTube links play in an embedded iframe; otherwise we use the external URL
 * directly, or the protected token-streamed endpoint for uploaded files.
 */
export default function InlineVideo({
  bookId,
  externalUrl,
  poster,
}: Readonly<{
  bookId: number;
  externalUrl?: string;
  poster?: string | null;
}>) {
  const [error, setError] = useState(false);
  const ytEmbed = youtubeEmbedUrl(externalUrl);
  const src = externalUrl ? externalUrl : mediaUrl(bookId, "video");

  if (ytEmbed) {
    return (
      <div className="max-w-md">
        <p className="mb-1 text-sm font-medium text-zinc-600 dark:text-zinc-400">Preview</p>
        <div className="overflow-hidden rounded-lg bg-black shadow-sm ring-1 ring-zinc-200 dark:ring-zinc-800">
          <iframe
            src={ytEmbed}
            title="Video preview"
            className="aspect-video w-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md">
      <p className="mb-1 text-sm font-medium text-zinc-600 dark:text-zinc-400">Preview</p>
      <div className="overflow-hidden rounded-lg bg-black shadow-sm ring-1 ring-zinc-200 dark:ring-zinc-800">
        <video
          src={src}
          controls
          playsInline
          preload="metadata"
          poster={poster ?? undefined}
          className="aspect-video w-full bg-black"
          onError={() => setError(true)}
          onCanPlay={() => setError(false)}
        >
          <track kind="captions" />
        </video>
      </div>
      {error && (
        <p className="mt-1 text-xs text-red-600 dark:text-red-400">
          Couldn&apos;t load the video here. Try the full Watch page.
        </p>
      )}
    </div>
  );
}
