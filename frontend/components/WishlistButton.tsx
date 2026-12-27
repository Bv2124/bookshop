"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { addToWishlist, ApiError, removeFromWishlist } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { track } from "@/lib/analytics";
import { toast } from "@/lib/toast";
import { applyWishlist } from "@/lib/wishlist";
import { Icon, UI_ICON } from "./FormatIcon";
import { btnSecondary } from "./ui";
import type { Book } from "@/lib/types";

/** The login URL that brings a guest back to the book and finishes the save
 *  (BookDetail reads `?wishlist=<id>` once they are signed in). */
export function wishlistLoginHref(bookId: number): string {
  return `/login?next=${encodeURIComponent(`/books/${bookId}?wishlist=${bookId}`)}`;
}

function failureText(err: unknown): string {
  // 400 = the server refuses (owned / unpublished); say so, otherwise generic.
  return err instanceof ApiError && err.status > 0 && err.status < 500
    ? err.message
    : "Couldn't update your wishlist. Please try again.";
}

/** Save `bookId` with the optimistic cache update; confirms with a toast. */
export async function saveToWishlist(bookId: number): Promise<boolean> {
  const rollback = applyWishlist(bookId, true);
  try {
    await addToWishlist(bookId);
    track("wishlist_add", { book: bookId });
    toast("Saved to your wishlist", { tone: "success", action: { label: "View", href: "/wishlist" } });
    return true;
  } catch (err) {
    rollback();
    toast(failureText(err), { tone: "error" });
    return false;
  }
}

/**
 * Heart toggle. Optimistic: the heart flips (and every cached list agrees) before the
 * server answers; a failure puts it back. Guests are sent to log in and the save is
 * completed when they come back. Owners never see it (a book you own can't be wished for).
 *
 * - `full`: heart + words (a secondary button).
 * - `icon`: a 44px bordered heart (the book page's buy box).
 * - `overlay`: a round heart that sits on a cover (book cards).
 */
export default function WishlistButton({
  book,
  className = "",
  variant = "full",
}: {
  book: Pick<Book, "id" | "in_wishlist" | "is_owned"> & { title?: string };
  className?: string;
  variant?: "full" | "icon" | "overlay";
}) {
  const { user } = useAuth();
  const router = useRouter();
  const [override, setOverride] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const serverValue = Boolean(book.in_wishlist);
  // The local value wins until the refreshed book catches up with it.
  if (override !== null && override === serverValue) setOverride(null);
  const on = override ?? serverValue;

  if (book.is_owned) return null;

  async function set(next: boolean) {
    setBusy(true);
    setOverride(next);
    const rollback = applyWishlist(book.id, next);
    try {
      if (next) {
        await addToWishlist(book.id);
        track("wishlist_add", { book: book.id });
        toast("Saved to your wishlist", { tone: "success", action: { label: "View", href: "/wishlist" } });
      } else {
        await removeFromWishlist(book.id);
        toast("Removed from your wishlist", { action: { label: "Undo", onClick: () => void set(true) } });
      }
    } catch (err) {
      rollback();
      setOverride(null);
      toast(failureText(err), { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  function toggle() {
    if (!user) {
      router.push(wishlistLoginHref(book.id));
      return;
    }
    if (!busy) void set(!on);
  }

  const name = book.title ? ` ${book.title}` : "";
  const aria = on ? `Remove${name} from wishlist` : `Add${name} to wishlist`;
  const heart = <Icon d={UI_ICON.heart} filled={on} className="h-5 w-5" />;

  if (variant === "overlay") {
    return (
      <button
        type="button"
        onClick={toggle}
        aria-pressed={on}
        aria-label={aria}
        title={aria}
        className={`inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/90 shadow-md ring-1 ring-black/5 backdrop-blur transition hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:bg-zinc-900/85 dark:ring-white/10 ${
          on ? "text-rose-600 dark:text-rose-400" : "text-zinc-700 dark:text-zinc-200"
        } ${className}`}
      >
        {heart}
      </button>
    );
  }

  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={toggle}
        aria-pressed={on}
        aria-label={aria}
        title={aria}
        className={`${btnSecondary} !min-h-11 w-11 !px-0 ${
          on ? "border-rose-300 text-rose-600 dark:border-rose-800 dark:text-rose-400" : ""
        } ${className}`}
      >
        {heart}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      aria-label={aria}
      className={`${btnSecondary} ${on ? "border-rose-300 text-rose-700 dark:border-rose-800 dark:text-rose-300" : ""} ${className}`}
    >
      {heart}
      <span>{on ? "In your wishlist" : "Add to wishlist"}</span>
    </button>
  );
}
