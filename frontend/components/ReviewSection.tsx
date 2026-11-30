"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  createReview,
  deleteReview,
  listReviews,
  updateReview,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Review } from "@/lib/types";
import RatingStars from "./RatingStars";
import { Alert, btnPrimary, btnSecondary, card, input, muted, Spinner } from "./ui";

/** Button styling for the small Edit/Delete links on a review card. */
const linkBtn =
  "rounded text-xs font-medium text-zinc-500 underline-offset-2 hover:text-zinc-900 hover:underline dark:text-zinc-400 dark:hover:text-zinc-100";

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Inline edit of the signed-in user's own review.
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editRating, setEditRating] = useState(0);
  const [editComment, setEditComment] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [editBusy, setEditBusy] = useState(false);

  const load = useCallback(() => {
    listReviews(bookId)
      .then((data) => {
        setReviews(data);
        setLoadError(null);
      })
      .catch((err) => setLoadError(errorText(err, "Couldn't load reviews.")))
      .finally(() => setLoading(false));
  }, [bookId]);

  useEffect(() => {
    load();
  }, [load]);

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
      setError(errorText(err, "Could not submit review."));
    } finally {
      setBusy(false);
    }
  }

  function startEdit(r: Review) {
    setEditingId(r.id);
    setEditRating(r.rating);
    setEditComment(r.comment);
    setEditError(null);
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (editingId == null) return;
    setEditBusy(true);
    setEditError(null);
    try {
      const updated = await updateReview(editingId, {
        rating: editRating,
        comment: editComment,
      });
      setReviews((list) => list.map((r) => (r.id === updated.id ? updated : r)));
      setEditingId(null);
    } catch (err) {
      setEditError(errorText(err, "Could not save your review."));
    } finally {
      setEditBusy(false);
    }
  }

  async function remove(r: Review) {
    const own = r.username === user?.username;
    const prompt = own ? "Delete your review?" : `Delete ${r.username}'s review?`;
    if (!window.confirm(prompt)) return;
    try {
      await deleteReview(r.id);
      setReviews((list) => list.filter((x) => x.id !== r.id));
      if (editingId === r.id) setEditingId(null);
    } catch (err) {
      setLoadError(errorText(err, "Could not delete the review."));
    }
  }

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
        Reviews {reviews.length > 0 && `(${reviews.length})`}
      </h2>

      {canReview && !alreadyReviewed && !loading && !loadError && (
        <form onSubmit={submit} className={`${card} space-y-3 p-4`}>
          {error && <Alert>{error}</Alert>}
          <div className="flex items-center gap-2">
            <span className="text-sm text-zinc-600 dark:text-zinc-400">Your rating:</span>
            <RatingStars value={rating} size="lg" onRate={setRating} />
          </div>
          <textarea
            className={input}
            rows={3}
            aria-label="Your review (optional)"
            placeholder="Share a few thoughts (optional)…"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <button type="submit" className={btnPrimary} disabled={busy}>
            {busy ? <Spinner /> : "Post review"}
          </button>
        </form>
      )}

      {loadError && <Alert>{loadError}</Alert>}

      {loading ? (
        <p className={`text-sm ${muted}`}>Loading reviews…</p>
      ) : reviews.length === 0 ? (
        !loadError && <p className={`text-sm ${muted}`}>No reviews yet.</p>
      ) : (
        <div className="space-y-3">
          {reviews.map((r) => {
            const own = Boolean(user) && r.username === user?.username;
            const canDelete = own || Boolean(user?.is_staff);

            if (editingId === r.id) {
              return (
                <form key={r.id} onSubmit={saveEdit} className={`${card} space-y-3 p-4`}>
                  {editError && <Alert>{editError}</Alert>}
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-zinc-600 dark:text-zinc-400">Your rating:</span>
                    <RatingStars value={editRating} size="lg" onRate={setEditRating} />
                  </div>
                  <textarea
                    className={input}
                    rows={3}
                    aria-label="Your review"
                    value={editComment}
                    onChange={(e) => setEditComment(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <button type="submit" className={btnPrimary} disabled={editBusy}>
                      {editBusy ? <Spinner /> : "Save"}
                    </button>
                    <button
                      type="button"
                      className={btnSecondary}
                      onClick={() => setEditingId(null)}
                      disabled={editBusy}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              );
            }

            return (
              <div key={r.id} className={`${card} p-4`}>
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium text-zinc-800 dark:text-zinc-200">
                    {r.username}
                    {own && <span className={`ml-1 text-xs font-normal ${muted}`}>(you)</span>}
                  </span>
                  <RatingStars value={r.rating} size="sm" />
                </div>
                {r.comment && (
                  <p className="mt-1 whitespace-pre-line text-sm text-zinc-600 dark:text-zinc-400">
                    {r.comment}
                  </p>
                )}
                {canDelete && (
                  <div className="mt-2 flex gap-3">
                    {own && (
                      <button type="button" className={linkBtn} onClick={() => startEdit(r)}>
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      className={linkBtn}
                      onClick={() => remove(r)}
                      aria-label={own ? "Delete your review" : `Delete ${r.username}'s review`}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
