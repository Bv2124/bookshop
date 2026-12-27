"use client";

import { useState } from "react";
import Link from "next/link";
import { createReview, deleteReview, listReviews, paths, updateReview } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { optimistic } from "@/lib/cache";
import { friendlyError, serverMessage } from "@/lib/errors";
import type { Paginated, Review } from "@/lib/types";
import { useApiData } from "@/lib/useApiData";
import { toast } from "@/lib/toast";
import RatingStars from "./RatingStars";
import { Alert, btnPrimary, btnSecondary, card, input, LoadError, muted, Skeleton, Spinner } from "./ui";

/** Button styling for the small Edit/Delete links on a review card (44px/36px tall). */
const linkBtn =
  "inline-flex min-h-11 items-center rounded px-1 text-xs font-medium sm:min-h-9 text-zinc-500 underline-offset-2 hover:text-zinc-900 hover:underline disabled:opacity-50 dark:text-zinc-400 dark:hover:text-zinc-100";

type ReviewPageData = Paginated<Review>;

/** How long a deleted review can be brought back. */
const UNDO_MS = 6000;

/** Rewrite the review lists of one book in the cache (every page, and the
 *  signed-in user's own `mine=1` entry). Returns the rollback. */
function patchReviews(
  bookId: number,
  edit: (results: Review[], path: string) => Review[]
): () => void {
  const base = `/reviews/?book=${bookId}`;
  return optimistic<ReviewPageData>(
    (path) => path === base || path.startsWith(`${base}&`),
    (data, path) => {
      const results = edit(data.results, path);
      return { ...data, results, count: Math.max(0, data.count + results.length - data.results.length) };
    }
  );
}

/** One page of reviews. Each page is its own cached request, so an optimistic
 *  edit or a refetch updates it wherever it is on screen. */
function ReviewPage({
  bookId,
  page,
  isLast,
  onMore,
  render,
}: {
  bookId: number;
  page: number;
  isLast: boolean;
  onMore: () => void;
  render: (r: Review) => React.ReactNode;
}) {
  const { data, error, loading, refreshing, reload } = useApiData(
    paths.reviews(bookId, { page }),
    () => listReviews(bookId, { page })
  );

  if (error) return <LoadError message={friendlyError(error, "Couldn't load reviews.")} onRetry={reload} />;
  if (loading)
    return (
      <div className="space-y-3" role="status" aria-label="Loading reviews">
        <Skeleton className="h-20 w-full rounded-lg" />
        {page === 1 && <Skeleton className="h-20 w-full rounded-lg" />}
      </div>
    );

  return (
    <>
      {data?.results.map((r) => render(r))}
      {isLast && data?.next && (
        <button type="button" className={btnSecondary} onClick={onMore} disabled={refreshing}>
          {refreshing ? <Spinner /> : "Show more reviews"}
        </button>
      )}
    </>
  );
}

export default function ReviewSection({
  bookId,
  canReview,
}: {
  bookId: number;
  canReview: boolean;
}) {
  const { user } = useAuth();
  const [pages, setPages] = useState(1);
  const first = useApiData(paths.reviews(bookId, { page: 1 }), () =>
    listReviews(bookId, { page: 1 })
  );
  // The user's own review comes from its own call: it may not be on page 1.
  const mine = useApiData(user ? paths.reviews(bookId, { mine: true }) : null, () =>
    listReviews(bookId, { mine: true })
  );
  const ownReview = mine.data?.results[0] ?? null;

  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  // Inline edit of the signed-in user's own review.
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editRating, setEditRating] = useState(0);
  const [editComment, setEditComment] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    if (rating < 1) {
      setNotice("Please pick a star rating.");
      return;
    }
    if (!user) return;
    const draft = { rating, comment };
    const temp: Review = {
      id: -Date.now(), // negative = not saved yet
      book: bookId,
      username: user.username,
      rating,
      comment,
      created_at: new Date().toISOString(),
    };
    // Show it (and hide the form) right away; roll back if the server says no.
    const rollback = patchReviews(bookId, (results, path) =>
      path.endsWith("page=1") || path.endsWith("mine=1") ? [temp, ...results] : results
    );
    setRating(0);
    setComment("");
    try {
      const saved = await createReview({ book: bookId, ...draft });
      patchReviews(bookId, (results) => results.map((r) => (r.id === temp.id ? saved : r)));
    } catch (err) {
      rollback();
      setRating(draft.rating);
      setComment(draft.comment);
      setNotice(serverMessage(err, "Could not submit your review. Please try again."));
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
    const id = editingId;
    const change = { rating: editRating, comment: editComment };
    const rollback = patchReviews(bookId, (results) =>
      results.map((r) => (r.id === id ? { ...r, ...change } : r))
    );
    setEditingId(null);
    try {
      const updated = await updateReview(id, change);
      patchReviews(bookId, (results) => results.map((r) => (r.id === id ? updated : r)));
    } catch (err) {
      rollback();
      // Reopen the form with what the user typed so nothing is lost.
      setEditingId(id);
      setEditError(serverMessage(err, "Could not save your review. Please try again."));
    }
  }

  /** Delete without a confirm dialog: the review disappears at once and an Undo
   *  toast keeps it recoverable. The server delete is only sent once the toast has
   *  had its chance (there is no "restore" endpoint to undo a real delete). */
  function remove(r: Review) {
    const own = r.username === user?.username;
    setNotice(null);
    const rollback = patchReviews(bookId, (results) => results.filter((x) => x.id !== r.id));
    if (editingId === r.id) setEditingId(null);
    let undone = false;
    const timer = window.setTimeout(async () => {
      if (undone) return;
      try {
        await deleteReview(r.id);
      } catch (err) {
        rollback();
        toast(serverMessage(err, "Could not delete the review. Please try again."), { tone: "error" });
      }
    }, UNDO_MS + 300);
    toast(own ? "Your review was deleted" : `${r.username}'s review was deleted`, {
      duration: UNDO_MS,
      action: {
        label: "Undo",
        onClick: () => {
          undone = true;
          window.clearTimeout(timer);
          rollback();
        },
      },
    });
  }

  function renderReview(r: Review) {
    const own = Boolean(user) && r.username === user?.username;
    const canDelete = own || Boolean(user?.is_staff);
    const unsaved = r.id < 0; // optimistic copy still being sent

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
            <button type="submit" className={btnPrimary}>
              Save
            </button>
            <button type="button" className={btnSecondary} onClick={() => setEditingId(null)}>
              Cancel
            </button>
          </div>
        </form>
      );
    }

    return (
      <div key={r.id} className={`${card} p-4 ${unsaved ? "opacity-70" : ""}`}>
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
          <div className="-ml-1 mt-1 flex gap-2">
            {own && (
              <button type="button" className={linkBtn} disabled={unsaved} onClick={() => startEdit(r)}>
                Edit
              </button>
            )}
            <button
              type="button"
              className={linkBtn}
              disabled={unsaved}
              onClick={() => remove(r)}
              aria-label={own ? "Delete your review" : `Delete ${r.username}'s review`}
            >
              Delete
            </button>
          </div>
        )}
      </div>
    );
  }

  const count = first.data?.count ?? 0;
  const showForm =
    canReview && Boolean(user) && !mine.loading && !mine.error && !ownReview && !first.error;

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
        Reviews {count > 0 && `(${count})`}
      </h2>

      {notice && <Alert>{notice}</Alert>}

      {showForm && (
        <form onSubmit={submit} className={`${card} space-y-3 p-4`}>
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
          <button type="submit" className={btnPrimary}>
            Post review
          </button>
        </form>
      )}

      {/* Say why there is no form instead of hiding it silently. */}
      {!canReview && (
        <p className={`text-sm ${muted}`}>
          {user ? (
            "Own this book to leave a review."
          ) : (
            <>
              <Link href={`/login?next=${encodeURIComponent(`/books/${bookId}#reviews`)}`} className="font-medium text-zinc-700 underline underline-offset-2 dark:text-zinc-300">
                Log in
              </Link>{" "}
              and own this book to leave a review.
            </>
          )}
        </p>
      )}

      {!first.loading && !first.error && count === 0 && (
        <div className="rounded-lg border border-dashed border-zinc-300 p-5 text-center dark:border-zinc-700">
          <p className="font-medium text-zinc-800 dark:text-zinc-200">No reviews yet</p>
          <p className={`mt-1 text-sm ${muted}`}>
            {showForm
              ? "Be the first: pick a star rating above and share a few words."
              : "Readers who get this book can leave the first review."}
          </p>
        </div>
      )}

      <div className="space-y-3">
        {Array.from({ length: pages }, (_, i) => (
          <ReviewPage
            key={i + 1}
            bookId={bookId}
            page={i + 1}
            isLast={i + 1 === pages}
            onMore={() => setPages((n) => n + 1)}
            render={renderReview}
          />
        ))}
      </div>
    </section>
  );
}
