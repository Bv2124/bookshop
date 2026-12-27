"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { notFound, useRouter } from "next/navigation";
import { ApiError, getCollection, getToken, isNotFound, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { useAuth } from "@/lib/auth";
import { priceLabel } from "@/lib/format";
import Container from "@/components/Container";
import BookCover, { thumbOf } from "@/components/BookCover";
import RatingStars from "@/components/RatingStars";
import type { Collection } from "@/lib/types";
import { Badge, btnPrimary, btnSecondary, card, LoadError, Skeleton } from "@/components/ui";
import { BookGridSkeleton } from "@/components/Skeletons";

/* eslint-disable @next/next/no-img-element */

const noSubscribe = () => () => {};

/** Interactive collection page. `initialCollection` is the anonymous copy the server
 *  rendered (for first paint and SEO); signed-in visitors get their own copy
 *  (ownership flags) from the API a moment later. */
export default function CollectionClient({
  slug,
  initialCollection,
}: {
  slug: string;
  initialCollection?: Collection;
}) {
  const router = useRouter();
  const { user } = useAuth();
  // Hydration-safe "is there a session token": false on the server and first render.
  const hasToken = useSyncExternalStore(noSubscribe, () => Boolean(getToken()), () => false);

  const { data: live, error: loadError, loading: liveLoading, reload } = useApiData(
    paths.collection(slug),
    () => getCollection(slug)
  );
  const collection = live ?? initialCollection;
  const loading = liveLoading && !initialCollection;
  // The server copy knows nothing about this visitor's purchases.
  const personalising = hasToken && live === undefined && !loadError;
  // An unknown collection renders the branded 404 page.
  const missing = isNotFound(loadError) && !initialCollection;
  const error = loadError && !collection
    ? loadError instanceof ApiError && loadError.status === 0
      ? loadError.message
      : "Couldn't load this collection. Please try again."
    : null;

  function buyBundle() {
    // Hand off to the checkout screen, which runs the real Razorpay flow and
    // returns here once the payment is verified. Logged-out buyers go through
    // login straight to checkout — the same path BuyButton uses.
    const checkout = `/checkout?type=collection&slug=${encodeURIComponent(slug)}`;
    router.push(user ? checkout : `/login?next=${encodeURIComponent(checkout)}`);
  }

  if (missing) notFound();

  if (error && !collection)
    return (
      <Container className="space-y-4">
        <LoadError message={error} onRetry={reload} />
        <Link href="/collections" className={btnSecondary}>
          ← All collections
        </Link>
      </Container>
    );
  if (loading || !collection)
    return (
      <Container className="space-y-6">
        <Skeleton className="h-4 w-32" />
        <div className={`${card} grid gap-6 p-6 sm:grid-cols-[200px_1fr]`}>
          <Skeleton className="aspect-[3/4] w-full rounded-xl" />
          <div className="space-y-3">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        </div>
        <BookGridSkeleton count={4} />
      </Container>
    );

  const books = collection.books ?? [];
  const price = Number(collection.price);
  const canBuyBundle = !collection.is_open && !collection.is_owned && price > 0;
  // Books bought individually still count towards the bundle's full price.
  const alreadyOwned = canBuyBundle ? books.filter((b) => b.is_owned).length : 0;

  return (
    <Container className="space-y-6">
      <Link href="/collections" className="anim-fade-up inline-block text-sm text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100">
        ← All collections
      </Link>

      {/* Header */}
      <header className={`${card} anim-fade-up overflow-hidden`} style={{ animationDelay: "60ms" }}>
        <div className="grid gap-6 p-6 sm:grid-cols-[200px_1fr]">
          <div className="overflow-hidden rounded-xl shadow-md ring-1 ring-black/5 dark:ring-white/10">
            {collection.cover_image ? (
              <img
                src={collection.cover_image}
                alt=""
                width={300}
                height={400}
                fetchPriority="high"
                decoding="async"
                className="aspect-[3/4] w-full object-cover"
              />
            ) : (
              <div className="flex aspect-[3/4] w-full items-center justify-center bg-gradient-to-br from-indigo-500 to-purple-600 text-5xl">
                📚
              </div>
            )}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {collection.is_open && <Badge tone="green">Free to read</Badge>}
              {collection.is_owned && !collection.is_open && <Badge tone="green">Owned</Badge>}
              <Badge tone="zinc">{collection.book_count} books</Badge>
            </div>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              {collection.title}
            </h1>
            {collection.tagline && (
              <p className="mt-1 text-lg text-zinc-600 dark:text-zinc-400">{collection.tagline}</p>
            )}
            {collection.description && (
              <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                {collection.description}
              </p>
            )}

            <div className="mt-5 flex flex-wrap items-center gap-3">
              {personalising ? (
                <Skeleton className="h-10 w-56" />
              ) : collection.is_open ? (
                <span className="text-sm font-medium text-emerald-600 dark:text-emerald-400">
                  ✓ All {collection.book_count} books are free — open any book below.
                </span>
              ) : collection.is_owned ? (
                <span className="text-sm font-medium text-emerald-600 dark:text-emerald-400">
                  ✓ You own this collection — read any book below.
                </span>
              ) : canBuyBundle ? (
                <>
                  <button onClick={buyBundle} className={btnPrimary}>
                    {`Buy whole collection · ${priceLabel(collection.price)}`}
                  </button>
                  <span className="text-sm text-zinc-500 dark:text-zinc-400">
                    or buy books individually below
                  </span>
                </>
              ) : (
                <span className="text-sm text-zinc-500 dark:text-zinc-400">
                  Buy any book below individually.
                </span>
              )}
            </div>
            {alreadyOwned > 0 && (
              <p className="mt-3 text-sm text-zinc-500 dark:text-zinc-400">
                You already own {alreadyOwned} of these books; the bundle is still full price.
              </p>
            )}
            {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
          </div>
        </div>
      </header>

      {/* Books: a card of its own, so the heading belongs to the grid it labels */}
      <section
        aria-labelledby="collection-books-heading"
        style={{ animationDelay: "120ms" }}
        className={`${card} anim-fade-up p-5 sm:p-6`}
      >
      <h2 id="collection-books-heading" className="mb-4 text-lg font-semibold text-zinc-900 dark:text-zinc-100">In this collection</h2>
      {books.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No books in this collection yet.</p>
      ) : (
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
          {books.map((book, i) => (
            <Link
              key={book.id}
              href={`/books/${book.id}`}
              className={`group ${i < 12 ? "anim-fade-up" : ""}`}
              style={i < 12 ? { animationDelay: `${180 + i * 40}ms` } : undefined}
            >
              <div className="relative overflow-hidden rounded-lg shadow-sm ring-1 ring-zinc-200 transition duration-300 dark:ring-zinc-800 group-hover:-translate-y-0.5 group-hover:shadow-md">
                <span className="absolute left-2 top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-zinc-900/80 text-xs font-semibold text-white">
                  {i + 1}
                </span>
                <BookCover
                  src={thumbOf(book)}
                  title={book.title}
                  className="aspect-[3/4] w-full"
                  priority={i < 4}
                />
                {book.is_owned && (
                  <span className="absolute right-2 top-2 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-semibold text-white">
                    {book.is_owned ? "▶ Read" : ""}
                  </span>
                )}
              </div>
              <p className="mt-2 truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">{book.title}</p>
              <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{book.author_name}</p>
              <div className="mt-0.5 flex items-center justify-between">
                <RatingStars value={book.average_rating} size="sm" />
                <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  {book.is_owned ? "Included" : priceLabel(book.price)}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
      </section>
    </Container>
  );
}
