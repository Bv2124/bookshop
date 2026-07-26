"use client";

import { useEffect, useState } from "react";
import { ApiError, createReview, listReviews } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Review } from "@/lib/types";
import RatingStars from "./RatingStars";
import { Alert, btnPrimary, card, input, Spinner } from "./ui";

export default function ReviewSection({
  bookId,
  canReview,
}: {
  bookId: number;
  canReview: boolean;
}) {
  const { user } = useAuth();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function load() {
    listReviews(bookId)
      .then(setReviews)
      .finally(() => setLoading(false));
  }
  useEffect(load, [bookId]);

  const alreadyReviewed = reviews.some((r) => r.username === user?.username);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (rating < 1) {
      setError("Please pick a star rating.");
      return;
    }
    setBusy(true);
    try {
      await createReview({ book: bookId, rating, comment });
      setRating(0);
      setComment("");
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not submit review.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
        Reviews {reviews.length > 0 && `(${reviews.length})`}
      </h2>

      {canReview && !alreadyReviewed && (
        <form onSubmit={submit} className={`${card} space-y-3 p-4`}>
          {error && <Alert>{error}</Alert>}
          <div className="flex items-center gap-2">
            <span className="text-sm text-zinc-600 dark:text-zinc-400">Your rating:</span>
            <RatingStars value={rating} size="lg" onRate={setRating} />
          </div>
          <input
            className={input}
            placeholder="Share a few thoughts (optional)…"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <button type="submit" className={btnPrimary} disabled={busy}>
            {busy ? <Spinner /> : "Post review"}
          </button>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Loading reviews…</p>
      ) : reviews.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No reviews yet.</p>
      ) : (
        <div className="space-y-3">
          {reviews.map((r) => (
            <div key={r.id} className={`${card} p-4`}>
              <div className="flex items-center justify-between">
                <span className="font-medium text-zinc-800 dark:text-zinc-200">{r.username}</span>
                <RatingStars value={r.rating} size="sm" />
              </div>
              {r.comment && (
                <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{r.comment}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
