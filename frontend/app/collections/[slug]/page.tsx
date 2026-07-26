"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { getCollection } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Collection } from "@/lib/types";
import { formatPrice } from "@/lib/format";
import Container from "@/components/Container";
import BookCover from "@/components/BookCover";
import RatingStars from "@/components/RatingStars";
import { Alert, btnPrimary, Badge, Spinner } from "@/components/ui";

/* eslint-disable @next/next/no-img-element */

export default function CollectionDetailPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const slug = params.slug;

  const [collection, setCollection] = useState<Collection | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    getCollection(slug)
      .then(setCollection)
      .catch(() => setError("Couldn't load this collection."));
  }, [slug]);

  useEffect(load, [load]);

  function buyBundle() {
    if (!user) {
      router.push(`/login?next=/collections/${slug}`);
      return;
    }
    // Hand off to the checkout screen, which runs the real Razorpay flow and
    // returns here (or to the library) once the payment is verified.
    router.push(`/checkout?type=collection&slug=${slug}`);
  }

  if (error && !collection) return <Container><Alert>{error}</Alert></Container>;
  if (!collection)
    return (
      <Container>
        <div className="flex justify-center py-20 text-zinc-400"><Spinner /></div>
      </Container>
    );

  const books = collection.books ?? [];
  const price = Number(collection.price);
  const canBuyBundle = !collection.is_open && !collection.is_owned && price > 0;

  return (
    <Container>
      <Link href="/collections" className="text-sm text-zinc-500 dark:text-zinc-400 hover:text-zinc-900">
        ← All collections
      </Link>

      {/* Header */}
      <header className="mt-3 overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="grid gap-6 p-6 sm:grid-cols-[200px_1fr]">
          <div className="overflow-hidden rounded-xl shadow-md ring-1 ring-black/5">
            {collection.cover_image ? (
              <img src={collection.cover_image} alt="" className="aspect-[3/4] w-full object-cover" />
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
              {collection.is_open ? (
                <span className="text-sm font-medium text-emerald-600">
                  ✓ All {collection.book_count} books are free — open any book below.
                </span>
              ) : collection.is_owned ? (
                <span className="text-sm font-medium text-emerald-600">
                  ✓ You own this collection — read any book below.
                </span>
              ) : canBuyBundle ? (
                <>
                  <button onClick={buyBundle} className={btnPrimary}>
                    {`Buy whole collection · ${formatPrice(collection.price)}`}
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
            {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
          </div>
        </div>
      </header>

      {/* Books */}
      <h2 className="mb-4 mt-8 text-lg font-semibold text-zinc-900 dark:text-zinc-100">In this collection</h2>
      {books.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No books in this collection yet.</p>
      ) : (
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
          {books.map((book, i) => (
            <Link key={book.id} href={`/books/${book.id}`} className="group">
              <div className="relative overflow-hidden rounded-xl shadow-sm ring-1 ring-zinc-200 transition-transform group-hover:-translate-y-1 group-hover:shadow-lg">
                <span className="absolute left-2 top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-zinc-900/80 text-xs font-semibold text-white">
                  {i + 1}
                </span>
                <BookCover src={book.cover_image} title={book.title} className="aspect-[3/4] w-full" />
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
                  {book.is_owned ? "Included" : formatPrice(book.price)}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </Container>
  );
}
