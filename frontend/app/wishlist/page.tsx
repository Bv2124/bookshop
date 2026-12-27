"use client";

import { useState } from "react";
import Link from "next/link";
import { addToWishlist, ApiError, listWishlist, paths, removeFromWishlist } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { friendlyError } from "@/lib/errors";
import { priceLabel } from "@/lib/format";
import { applyWishlist } from "@/lib/wishlist";
import { toast } from "@/lib/toast";
import type { Book } from "@/lib/types";
import ProtectedRoute from "@/components/ProtectedRoute";
import Container from "@/components/Container";
import { PageHeader } from "@/components/PageKit";
import BookCover, { thumbOf } from "@/components/BookCover";
import Pagination from "@/components/Pagination";
import { RowsSkeleton } from "@/components/Skeletons";
import { Badge, btnCta, btnPrimary, btnSecondary, card, LoadError, muted } from "@/components/ui";

function WishlistList() {
  const [page, setPage] = useState(1);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const { data, error, loading, stale, reload } = useApiData(
    paths.wishlist({ page }),
    () => listWishlist({ page }),
    { keepPrevious: true }
  );
  const books = data?.results ?? [];

  /** Gone from the screen at once, with an Undo toast; put back if the server refuses. */
  async function remove(book: Book) {
    setRemoveError(null);
    const rollback = applyWishlist(book.id, false);
    try {
      await removeFromWishlist(book.id);
    } catch (err) {
      rollback();
      setRemoveError(
        err instanceof ApiError && err.status > 0 && err.status < 500
          ? err.message
          : "Couldn't remove that book. Please try again."
      );
      return;
    }
    toast(`Removed “${book.title}”`, {
      action: {
        label: "Undo",
        onClick: () => {
          // Restore the row where it was, then save it again on the server.
          rollback();
          addToWishlist(book.id).catch(() => {
            applyWishlist(book.id, false);
            toast("Couldn't put that book back. Please try again.", { tone: "error" });
          });
        },
      },
    });
  }

  if (loading) return <RowsSkeleton count={3} rowClassName="h-36" />;
  if (error)
    return (
      <LoadError
        message={friendlyError(error, "Couldn't load your wishlist. Please try again.")}
        onRetry={reload}
      />
    );
  if (books.length === 0)
    return (
      <div className={`${card} anim-fade-up p-10 text-center`}>
        <p className="text-zinc-700 dark:text-zinc-300">Your wishlist is empty.</p>
        <p className={`mt-1 text-sm ${muted}`}>Tap the heart on a book to save it for later.</p>
        <Link href="/books" className={`${btnPrimary} mt-4`}>
          Browse the store
        </Link>
      </div>
    );

  return (
    <div className="space-y-4">
      {removeError && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {removeError}
        </p>
      )}
      <ul className={`space-y-4 transition-opacity ${stale ? "opacity-60" : ""}`} aria-busy={stale}>
        {books.map((book, i) => (
          <li
            key={book.id}
            className={`${card} flex gap-4 p-4 transition-shadow duration-300 hover:shadow-md ${i < 12 ? "anim-fade-up" : ""}`}
            style={i < 12 ? { animationDelay: `${60 + i * 40}ms` } : undefined}
          >
            <Link href={`/books/${book.id}`} className="shrink-0" aria-label={`Open ${book.title}`}>
              <BookCover src={thumbOf(book)} title={book.title} className="h-32 w-24 rounded-md" priority={i < 3} />
            </Link>
            <div className="flex min-w-0 flex-1 flex-col">
              <Link
                href={`/books/${book.id}`}
                className="font-semibold text-zinc-900 hover:underline dark:text-zinc-100"
              >
                {book.title}
              </Link>
              <p className={`text-sm ${muted}`}>{book.author_name}</p>
              <p className="mt-1 flex items-center gap-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                {priceLabel(book.price)}
                {!book.in_stock && <Badge>Unavailable</Badge>}
              </p>
              <div className="mt-auto flex flex-wrap gap-2 pt-3">
                {book.in_stock && (
                  <Link href={`/checkout?type=book&id=${book.id}`} className={`${btnCta} !min-h-11 !px-4 !py-2 !text-sm sm:!min-h-9`}>
                    {Number(book.price) === 0 ? "Get for free" : "Buy now"}
                  </Link>
                )}
                <button
                  type="button"
                  className={btnSecondary}
                  onClick={() => void remove(book)}
                  aria-label={`Remove ${book.title} from wishlist`}
                >
                  Remove
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <Pagination count={data?.count ?? 0} page={page} onPageChange={setPage} />
    </div>
  );
}

export default function WishlistPage() {
  return (
    <ProtectedRoute>
      <Container className="space-y-5">
        <PageHeader title="Wishlist" subtitle="Books you've saved for later." />
        <WishlistList />
      </Container>
    </ProtectedRoute>
  );
}
