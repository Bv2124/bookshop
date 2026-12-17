"use client";

import { useCallback, useEffect, useState } from "react";
import { notFound, useParams } from "next/navigation";
import Link from "next/link";
import { ApiError, getBook, isNotFound } from "@/lib/api";
import type { Book } from "@/lib/types";
import { formatDuration, priceLabel } from "@/lib/format";
import BookCover from "@/components/BookCover";
import BuyButton from "@/components/BuyButton";
import RatingStars from "@/components/RatingStars";
import ReviewSection from "@/components/ReviewSection";
import InlineVideo from "@/components/InlineVideo";
import Container from "@/components/Container";
import { Alert, Badge, btnPrimary, btnSecondary, card, PageLoader } from "@/components/ui";

export default function BookDetailPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);

  const [book, setBook] = useState<Book | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  const load = useCallback(() => {
    getBook(id)
      .then(setBook)
      .catch((err) =>
        // DRF's "No Book matches the given query." isn't for customers: an
        // unknown book renders the branded 404 page instead.
        isNotFound(err)
          ? setMissing(true)
          : setError(
              err instanceof ApiError && err.status === 0
                ? err.message
                : "Couldn't load this book. Please try again."
            )
      )
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (missing || !Number.isFinite(id)) notFound();

  if (loading)
    return (
      <Container>
        <PageLoader label="Loading…" />
      </Container>
    );

  if (error || !book)
    return (
      <Container className="space-y-4">
        <Alert>{error ?? "Couldn't load this book. Please try again."}</Alert>
        <Link href="/books" className={btnSecondary}>
          ← Back to store
        </Link>
      </Container>
    );

  const audioLength = formatDuration(book.audio_duration);
  const videoLength = formatDuration(book.video_duration);

  return (
    <Container className="space-y-8">
      <Link href="/books" className="text-sm text-zinc-500 dark:text-zinc-400 hover:underline">
        ← Back to store
      </Link>

      <div className="grid gap-6 sm:grid-cols-[200px_1fr]">
        <BookCover
          src={book.cover_image}
          title={book.title}
          className="aspect-[3/4] w-full rounded-lg shadow-sm"
        />

        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">{book.title}</h1>
          <p className="mt-1 text-zinc-500 dark:text-zinc-400">by {book.author_name}</p>
          {book.publisher_slug && book.publisher_name && (
            <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">
              Published by{" "}
              <Link
                href={`/publishers/${book.publisher_slug}`}
                className="font-medium text-zinc-700 underline underline-offset-2 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white"
              >
                {book.publisher_name}
              </Link>
            </p>
          )}

          <div className="mt-2 flex items-center gap-3">
            <RatingStars value={book.average_rating} />
            {book.average_rating != null && (
              <span className="text-sm text-zinc-500 dark:text-zinc-400">{book.average_rating} / 5</span>
            )}
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            {book.has_pdf && (
              <Badge>
                <span aria-hidden="true">📖</span>&nbsp;PDF
                {book.page_count ? ` · ${book.page_count} pages` : ""}
              </Badge>
            )}
            {book.has_audio && (
              <Badge>
                <span aria-hidden="true">🎧</span>&nbsp;Audiobook
                {audioLength && ` · ${audioLength}`}
              </Badge>
            )}
            {book.has_video && (
              <Badge>
                <span aria-hidden="true">🎬</span>&nbsp;Video
                {videoLength && ` · ${videoLength}`}
              </Badge>
            )}
            {book.is_owned && <Badge tone="green">In your library</Badge>}
          </div>

          {book.description && (
            <p className="mt-4 whitespace-pre-line text-zinc-600 dark:text-zinc-400">
              {book.description}
            </p>
          )}

          <div className="mt-6">
            {book.is_owned ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  {book.has_pdf && (
                    <Link href={`/read/${book.id}`} className={btnPrimary}>
                      📖 Read
                    </Link>
                  )}
                  {book.has_audio && (
                    <Link href={`/listen/${book.id}`} className={btnSecondary}>
                      🎧 Listen
                    </Link>
                  )}
                  {book.has_video && (
                    <Link href={`/watch/${book.id}`} className={btnSecondary}>
                      🎬 Watch fullscreen
                    </Link>
                  )}
                  {!book.has_pdf && !book.has_audio && !book.has_video && (
                    <p className="text-sm text-zinc-500 dark:text-zinc-400">
                      You own this, but no readable files have been uploaded yet.
                    </p>
                  )}
                </div>
                {book.has_video && (
                  <InlineVideo
                    bookId={book.id}
                    externalUrl={book.video_url}
                    poster={book.cover_image}
                  />
                )}
              </div>
            ) : (
              <div>
                <p className="mb-2 text-2xl font-bold text-zinc-900 dark:text-zinc-100">
                  {priceLabel(book.price)}
                </p>
                <BuyButton bookId={book.id} price={book.price} inStock={book.in_stock} />
              </div>
            )}
          </div>
        </div>
      </div>

      <div className={`${card} p-6`}>
        <ReviewSection bookId={book.id} canReview={book.is_owned} />
      </div>
    </Container>
  );
}
