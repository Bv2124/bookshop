"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { addToWishlist, ApiError, removeFromWishlist } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { track } from "@/lib/analytics";
import { applyWishlist } from "@/lib/wishlist";
import { btnSecondary } from "./ui";
import type { Book } from "@/lib/types";

/**
 * Heart toggle. Optimistic: the heart flips (and every cached list agrees) before the
 * server answers; a failure puts it back. Guests are sent to log in and return here.
 * Owners never see it (a book you own can't be wished for).
 */
export default function WishlistButton({
  book,
  className = "",
}: {
  book: Pick<Book, "id" | "in_wishlist" | "is_owned">;
  className?: string;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const [override, setOverride] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const serverValue = Boolean(book.in_wishlist);
  // The local value wins until the refreshed book catches up with it.
  if (override !== null && override === serverValue) setOverride(null);
  const on = override ?? serverValue;

  if (book.is_owned) return null;

  async function toggle() {
    if (!user) {
      const here = `${window.location.pathname}${window.location.search}`;
      router.push(`/login?next=${encodeURIComponent(here)}`);
      return;
    }
    if (busy) return;
    const next = !on;
    setBusy(true);
    setError(null);
    setOverride(next);
    const rollback = applyWishlist(book.id, next);
    try {
      if (next) {
        await addToWishlist(book.id);
        track("wishlist_add", { book: book.id });
      } else {
        await removeFromWishlist(book.id);
      }
    } catch (err) {
      rollback();
      setOverride(null);
      // 400 = the server refuses (owned / unpublished); say so, otherwise generic.
      setError(
        err instanceof ApiError && err.status > 0 && err.status < 500
          ? err.message
          : "Couldn't update your wishlist. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={toggle}
        aria-pressed={on}
        aria-label={on ? "Remove from wishlist" : "Add to wishlist"}
        className={`${btnSecondary} ${on ? "border-rose-300 text-rose-700 dark:border-rose-800 dark:text-rose-300" : ""}`}
      >
        <span aria-hidden="true">{on ? "♥" : "♡"}</span>
        <span>{on ? "In your wishlist" : "Add to wishlist"}</span>
      </button>
      {error && (
        <p role="alert" className="mt-1 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}
