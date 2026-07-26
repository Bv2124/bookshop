"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getFeaturedCollections } from "@/lib/api";
import type { Collection } from "@/lib/types";
import { formatPrice } from "@/lib/format";
import { isYouTube, youtubeId } from "@/lib/youtube";

/* eslint-disable @next/next/no-img-element */

/** Background media for one brochure slide: YouTube, a direct video, an image,
 *  or a gradient fallback. Only the active slide mounts heavy media. */
function SlideMedia({ c, active }: { c: Collection; active: boolean }) {
  if (active && c.promo_video_url && isYouTube(c.promo_video_url)) {
    const id = youtubeId(c.promo_video_url);
    return (
      <iframe
        title={c.title}
        className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover"
        src={`https://www.youtube.com/embed/${id}?autoplay=1&mute=1&loop=1&playlist=${id}&controls=0&modestbranding=1&playsinline=1`}
        allow="autoplay; encrypted-media"
      />
    );
  }
  if (active && c.promo_video_url) {
    return (
      <video
        className="absolute inset-0 h-full w-full object-cover"
        src={c.promo_video_url}
        autoPlay
        muted
        loop
        playsInline
      />
    );
  }
  if (c.promo_image || c.cover_image) {
    return (
      <img
        src={(c.promo_image || c.cover_image)!}
        alt=""
        className="absolute inset-0 h-full w-full object-cover"
      />
    );
  }
  return <div className="absolute inset-0 bg-gradient-to-br from-indigo-600 via-purple-600 to-fuchsia-700" />;
}

export default function CollectionBrochure() {
  const [items, setItems] = useState<Collection[]>([]);
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    getFeaturedCollections()
      .then((cs) => setItems(cs.filter((c) => c.is_published)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (paused || items.length <= 1) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % items.length), 6500);
    return () => clearInterval(t);
  }, [paused, items.length]);

  if (items.length === 0) return null;
  const active = items[idx];
  const go = (n: number) => setIdx((n + items.length) % items.length);
  const audioSrc = active.promo_audio;

  return (
    <section
      className="relative"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="relative aspect-[16/10] overflow-hidden rounded-3xl ring-1 ring-white/10 sm:aspect-[21/9]">
        {/* Slides (crossfade) */}
        {items.map((c, i) => (
          <div
            key={c.id}
            className={`absolute inset-0 transition-opacity duration-700 ${
              i === idx ? "opacity-100" : "opacity-0"
            }`}
            aria-hidden={i !== idx}
          >
            <SlideMedia c={c} active={i === idx} />
            <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/40 to-transparent" />
          </div>
        ))}

        {/* Content overlay (always reflects the active slide) */}
        <div className="relative flex h-full flex-col justify-end p-6 sm:p-10">
          <span className="inline-flex w-fit items-center rounded-full bg-emerald-500/90 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-white">
            ✨ Featured collection
          </span>
          <h2 className="mt-3 max-w-2xl text-3xl font-extrabold leading-tight text-white sm:text-5xl">
            {active.title}
          </h2>
          {active.tagline && (
            <p className="mt-2 max-w-xl text-base text-zinc-200 sm:text-lg">{active.tagline}</p>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Link
              href={`/collections/${active.slug}`}
              className="rounded-full bg-white dark:bg-zinc-900 px-6 py-2.5 font-semibold text-zinc-900 dark:text-zinc-100 transition-transform hover:scale-105"
            >
              Explore →
            </Link>
            <span className="text-sm font-medium text-zinc-300">
              {active.book_count} books
              {active.is_open
                ? " · Free"
                : Number(active.price) > 0
                  ? ` · ${formatPrice(active.price)}`
                  : ""}
            </span>
            {audioSrc && (
              <button
                onClick={() => setMuted((m) => !m)}
                className="rounded-full border border-white/30 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10"
              >
                {muted ? "🔊 Play promo audio" : "🔇 Mute"}
              </button>
            )}
          </div>
        </div>

        {/* Arrows */}
        {items.length > 1 && (
          <>
            <button
              aria-label="Previous"
              onClick={() => go(idx - 1)}
              className="absolute left-3 top-1/2 hidden -translate-y-1/2 rounded-full bg-black/40 p-2 text-white backdrop-blur hover:bg-black/60 sm:block"
            >
              ‹
            </button>
            <button
              aria-label="Next"
              onClick={() => go(idx + 1)}
              className="absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-full bg-black/40 p-2 text-white backdrop-blur hover:bg-black/60 sm:block"
            >
              ›
            </button>
          </>
        )}

        {/* Dots */}
        {items.length > 1 && (
          <div className="absolute bottom-4 right-5 flex gap-1.5">
            {items.map((c, i) => (
              <button
                key={c.id}
                aria-label={`Go to slide ${i + 1}`}
                onClick={() => setIdx(i)}
                className={`h-1.5 rounded-full transition-all ${
                  i === idx ? "w-6 bg-white dark:bg-zinc-900" : "w-1.5 bg-white/50 hover:bg-white/80"
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {/* Hidden audio element for the optional promo clip */}
      {audioSrc && (
        <audio src={audioSrc} autoPlay={!muted} muted={muted} loop key={audioSrc} />
      )}
    </section>
  );
}
