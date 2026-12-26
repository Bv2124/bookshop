"use client";

import { useConstrainedNetwork } from "@/lib/network";

/**
 * The artwork inside <PageLoader>: the looping transparent Vaasi WebP (~130 KB) on a normal
 * connection, or the still logo + a CSS spinner when data-saver is on or the
 * connection is 2G or slower (the animation would compete with the page's own data).
 */
export default function LoaderArt({ label }: { label: string }) {
  const constrained = useConstrainedNetwork();
  if (constrained) {
    return (
      <div className="flex flex-col items-center gap-3 py-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/icon_transparent.webp"
          alt=""
          width={64}
          height={64}
          draggable={false}
          className="h-12 w-auto select-none"
        />
        <span
          className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
          aria-hidden="true"
        />
        <p className="text-sm">{label}</p>
      </div>
    );
  }
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/vaasi-loading-loop.webp"
        alt=""
        width={640}
        height={360}
        draggable={false}
        className="h-auto w-64 select-none mix-blend-multiply sm:w-72 dark:mix-blend-screen dark:hue-rotate-180 dark:invert"
      />
      <p className="-mt-8 text-sm">{label}</p>
    </>
  );
}
