"use client";

import { muted } from "./ui";

/**
 * Star rating. Read-only by default; pass `onRate` to make it interactive
 * (used in the review form). A book nobody has rated says "Not rated yet":
 * five grey stars would read as a bad rating.
 */
export default function RatingStars({
  value,
  size = "md",
  onRate,
}: {
  value: number | null;
  size?: "sm" | "md" | "lg";
  onRate?: (rating: number) => void;
}) {
  const interactive = Boolean(onRate);
  if (value == null && !interactive) {
    return (
      <span className={`${size === "sm" ? "text-xs" : "text-sm"} ${muted}`}>Not rated yet</span>
    );
  }
  const v = value ?? 0;
  const px = { sm: "text-sm", md: "text-lg", lg: "text-2xl" }[size];
  // Averages arrive as e.g. 4.333…; one decimal is plenty for a screen reader.
  const spoken = `Rating: ${Math.round(v * 10) / 10} of 5`;

  return (
    <span
      className={`inline-flex items-center ${px} ${interactive ? "-mx-1.5" : ""}`}
      role={interactive ? "group" : "img"}
      aria-label={interactive ? "Choose a rating" : spoken}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= Math.round(v);
        const cls = filled ? "text-amber-400" : "text-zinc-300 dark:text-zinc-600";
        if (interactive) {
          return (
            <button
              key={star}
              type="button"
              onClick={() => onRate?.(star)}
              // A 44px target per star (Fitts): the glyph stays the same size.
              className={`${cls} inline-flex h-11 w-11 items-center justify-center rounded-md leading-none transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400`}
              aria-label={`${star} star${star === 1 ? "" : "s"}`}
              aria-pressed={star === v}
            >
              ★
            </button>
          );
        }
        return (
          <span key={star} className={cls} aria-hidden="true">
            ★
          </span>
        );
      })}
    </span>
  );
}
