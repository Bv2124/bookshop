"use client";

import { useState } from "react";
import { mediaUrl } from "@/lib/api";

/**
 * A compact inline video player for the book detail page (owners only).
 * Uses the external URL directly when present, otherwise the protected
 * token-streamed endpoint.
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
  const src = externalUrl ? externalUrl : mediaUrl(bookId, "video");

  return (
    <div className="max-w-md">
      <p className="mb-1 text-sm font-medium text-zinc-600">Preview</p>
      <div className="overflow-hidden rounded-lg bg-black shadow-sm ring-1 ring-zinc-200">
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
        <p className="mt-1 text-xs text-red-600">
          Couldn&apos;t load the video here. Try the full Watch page.
        </p>
      )}
    </div>
  );
}
