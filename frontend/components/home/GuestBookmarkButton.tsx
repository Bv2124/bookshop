"use client";

import { useSyncExternalStore } from "react";
import { track } from "@/lib/analytics";
import { isBookmarked, readShelf, serverShelf, subscribeShelf, toggleBookmark, type GuestBook } from "@/lib/guestShelf";
import { toast } from "@/lib/toast";

/** Read the guest shelf as live state (re-renders on any change, in any tab). */
export function useGuestShelf() {
  return useSyncExternalStore(subscribeShelf, readShelf, serverShelf);
}

/**
 * Bookmark for signed-out visitors: saved in this browser, with a gentle nudge to
 * create an account so it follows them to other devices. Signed-in readers use the
 * real wishlist instead, so render this only for guests.
 */
export default function GuestBookmarkButton({
  book,
  className = "",
  signupHref = "/register",
}: {
  book: GuestBook;
  className?: string;
  signupHref?: string;
}) {
  const shelf = useGuestShelf();
  const on = isBookmarked(shelf, book.id);

  function onClick() {
    const saved = toggleBookmark(book);
    if (saved) {
      track("guest_bookmark", { book: book.id });
      toast("Saved in this browser. Create a free account to sync it across devices.", {
        action: { label: "Create free account", href: signupHref },
      });
    } else {
      toast("Removed from your saved titles.", { duration: 2500 });
    }
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      aria-label={on ? `Remove ${book.title} from saved titles` : `Save ${book.title} for later`}
      title={on ? "Saved in this browser" : "Save for later"}
      className={`inline-flex items-center justify-center gap-1 rounded-full text-sm font-semibold transition-colors ${
        on
          ? "bg-rose-100 text-rose-700 hover:bg-rose-200 dark:bg-rose-950/60 dark:text-rose-300"
          : "bg-zinc-900/5 text-zinc-700 hover:bg-zinc-900/10 dark:bg-white/10 dark:text-zinc-200 dark:hover:bg-white/20"
      } ${className}`}
    >
      <span aria-hidden>{on ? "✓" : "+"}</span>
      <span>{on ? "Saved" : "Save"}</span>
    </button>
  );
}
