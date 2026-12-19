"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { getFeaturedCollections, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { useVisibleInterval } from "@/lib/useVisibleInterval";
import { Skeleton } from "@/components/ui";
import type { Collection } from "@/lib/types";
import { priceLabel } from "@/lib/format";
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
        loading={active ? "eager" : "lazy"}
        decoding="async"
        className="absolute inset-0 h-full w-full object-cover"
      />
    );
  }
  return <div className="absolute inset-0 bg-gradient-to-br from-indigo-600 via-purple-600 to-fuchsia-700" />;
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const mq = window.matchMedia(REDUCED_MOTION);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** Live prefers-reduced-motion flag (false during SSR). */
function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false
  );
}

export default function CollectionBrochure() {
  const featured = useApiData(paths.featuredCollections(), getFeaturedCollections);
  const items = useMemo(
    () => (featured.data ?? []).filter((c) => c.is_published),
    [featured.data]
  );
  const [idx, setIdx] = useState(0);
  // Hover/focus inside the brochure pauses rotation for as long as it lasts.
  const [hovering, setHovering] = useState(false);
  // The viewer's explicit Pause/Play choice; null = follow prefers-reduced-motion.
  const [rotationChoice, setRotationChoice] = useState<boolean | null>(null);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const autoRotate = rotationChoice ?? !reducedMotion;

  // Promo audio belongs to its slide, so rotation also holds while it plays. It
  // also holds while the tab is hidden or the carousel is off-screen. Reduced
  // motion is already honoured by `autoRotate` (an explicit Play overrides it).
  const rootRef = useRef<HTMLElement>(null);
  useVisibleInterval(() => setIdx((i) => (i + 1) % items.length), 6500, rootRef, {
    enabled: autoRotate && !hovering && !audioPlaying && items.length > 1,
    ignoreReducedMotion: true,
  });

  // Reserve the carousel's space while the first answer is on its way.
  if (featured.loading) return <Skeleton className="aspect-[16/10] w-full rounded-3xl sm:aspect-[21/9]" />;
  if (items.length === 0) return null;
  const active = items[idx % items.length];
  const audioSrc = active.promo_audio;

  function stopAudio() {
    audioRef.current?.pause();
    setAudioPlaying(false);
  }

  function go(n: number) {
    // Changing slide swaps the clip; stop rather than auto-play the next one.
    stopAudio();
    setIdx((n + items.length) % items.length);
  }

  /** Driven through the element (FE-20): toggling autoPlay/muted props does
   *  not start a stopped <audio>, and play() must run inside the click. */
  function toggleAudio() {
    const el = audioRef.current;
    if (!el) return;
    if (audioPlaying) {
      stopAudio();
      return;
    }
    setAudioPlaying(true);
    el.play().catch(() => {
      // Blocked or failed to load: just show the button as stopped again.
      setAudioPlaying(false);
    });
  }

  return (
    <section
      ref={rootRef}
      className="relative"
      aria-roledescription="carousel"
      aria-label="Featured collections"
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onFocus={() => setHovering(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHovering(false);
      }}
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
              className="rounded-full bg-white px-6 py-2.5 font-semibold text-zinc-900 transition-transform hover:scale-105"
            >
              Explore →
            </Link>
            <span className="text-sm font-medium text-zinc-300">
              {active.book_count} books
              {/* A ₹0 collection that isn't open isn't sold as a bundle: no price. */}
              {active.is_open
                ? " · Free"
                : Number(active.price) > 0
                  ? ` · ${priceLabel(active.price)}`
                  : ""}
            </span>
            {audioSrc && (
              <button
                type="button"
                onClick={toggleAudio}
                aria-pressed={audioPlaying}
                className="rounded-full border border-white/30 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10"
              >
                <span aria-hidden>{audioPlaying ? "🔇" : "🔊"}</span>{" "}
                {audioPlaying ? "Stop promo audio" : "Play promo audio"}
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

        {/* Rotation control + dots */}
        {items.length > 1 && (
          <div className="absolute right-5 top-4 flex items-center gap-1.5 sm:bottom-4 sm:top-auto">
            <button
              type="button"
              onClick={() => setRotationChoice(!autoRotate)}
              aria-pressed={!autoRotate}
              className="mr-1.5 rounded-full bg-black/40 px-2.5 py-1 text-xs font-medium text-white backdrop-blur hover:bg-black/60"
            >
              <span aria-hidden>{autoRotate ? "❚❚ Pause" : "▶ Play"}</span>
              <span className="sr-only">Pause slideshow</span>
            </button>
            {items.map((c, i) => (
              <button
                key={c.id}
                type="button"
                aria-label={`Go to slide ${i + 1}`}
                aria-current={i === idx ? "true" : undefined}
                onClick={() => go(i)}
                className={`h-1.5 rounded-full transition-all ${
                  i === idx ? "w-6 bg-white" : "w-1.5 bg-white/50 hover:bg-white/80"
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {/* Hidden audio element for the optional promo clip (played via the ref) */}
      {audioSrc && (
        <audio
          ref={audioRef}
          src={audioSrc}
          loop
          preload="none"
          key={audioSrc}
          onPause={() => setAudioPlaying(false)}
        />
      )}
    </section>
  );
}
