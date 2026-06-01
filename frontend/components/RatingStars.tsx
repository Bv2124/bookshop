"use client";

/**
 * Star rating. Read-only by default; pass `onRate` to make it interactive
 * (used in the review form).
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
  const v = value ?? 0;
  const px = { sm: "text-sm", md: "text-lg", lg: "text-2xl" }[size];
  const interactive = Boolean(onRate);

  return (
    <span className={`inline-flex items-center ${px}`} aria-label={`Rating: ${v} of 5`}>
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= Math.round(v);
        const cls = filled ? "text-amber-400" : "text-zinc-300";
        if (interactive) {
          return (
            <button
              key={star}
              type="button"
              onClick={() => onRate?.(star)}
              className={`${cls} transition-transform hover:scale-110`}
              aria-label={`${star} star${star === 1 ? "" : "s"}`}
            >
              ★
            </button>
          );
        }
        return (
          <span key={star} className={cls}>
            ★
          </span>
        );
      })}
    </span>
  );
}
