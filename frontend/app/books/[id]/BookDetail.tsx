"use client";

import { useEffect, useSyncExternalStore } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ApiError, getBook, getCertificate, getToken, isNotFound, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { track } from "@/lib/analytics";
import { ticketPrefetchProps } from "@/lib/mediaTicket";
import { formatDuration, priceLabel, ratingLabel, readersLabel } from "@/lib/format";
import type { Book } from "@/lib/types";
import BookCover from "@/components/BookCover";
import BuyButton from "@/components/BuyButton";
import RatingStars from "@/components/RatingStars";
import ReviewSection from "@/components/ReviewSection";
import BookShelf from "@/components/BookShelf";
import FurtherLinks from "@/components/FurtherLinks";
import InlineVideo from "@/components/InlineVideo";
import OfflineToggle from "@/components/OfflineToggle";
import PeekButton from "@/components/sample/PeekButton";
import WishlistButton from "@/components/WishlistButton";
import Container from "@/components/Container";
import { Badge, btnPrimary, btnSecondary, card, LoadError, muted, Skeleton } from "@/components/ui";

const noopSubscribe = () => () => {};

/** What the purchase includes, as a plain list ("what you get"). */
function WhatYouGet({ book, audioLength, videoLength }: { book: Book; audioLength: string; videoLength: string }) {
  const items = [
    book.has_pdf && {
      icon: "📖",
      name: "PDF to read online",
      detail: book.page_count ? `${book.page_count} pages` : "",
    },
    book.has_audio && { icon: "🎧", name: "Audiobook", detail: audioLength },
    book.has_video && { icon: "🎬", name: "Video", detail: videoLength },
    book.has_quiz && { icon: "🧠", name: "Quiz with a completion certificate", detail: "" },
  ].filter(Boolean) as { icon: string; name: string; detail: string }[];
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="get-heading" className="mt-5">
      <h2 id="get-heading" className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
        What you get
      </h2>
      <ul className="mt-2 space-y-1 text-sm text-zinc-600 dark:text-zinc-400">
        {items.map((it) => (
          <li key={it.name} className="flex items-center gap-2">
            <span aria-hidden="true">{it.icon}</span>
            <span>
              {it.name}
              {it.detail && <span className={muted}> · {it.detail}</span>}
            </span>
          </li>
        ))}
        <li className="flex items-center gap-2">
          <span aria-hidden="true">♾️</span>
          <span>Yours to keep — read on any device, save for offline</span>
        </li>
      </ul>
    </section>
  );
}

export default function BookDetail({
  bookId,
  initialBook,
}: {
  bookId: number;
  /** The anonymous copy the server rendered; replaced by the personalised one. */
  initialBook?: Book;
}) {
  const id = bookId;
  const validId = Number.isFinite(id);
  // Cached per book: revisits paint instantly and refresh quietly.
  const { data, error: loadError, loading, reload } = useApiData(
    validId ? paths.book(id) : null,
    () => getBook(id)
  );
  const book = data ?? initialBook;

  // The server copy is the signed-out view (not owned, no video link). A signed-in
  // visitor must not see "Buy" flash before their own copy arrives, so the action
  // area waits for it. (useSyncExternalStore keeps hydration identical to the server.)
  const signedInHint = useSyncExternalStore(noopSubscribe, () => Boolean(getToken()), () => false);
  const personalising = !data && signedInHint;

  const owned = Boolean(book?.is_owned);
  const hasQuiz = Boolean(book?.has_quiz);
  // 404 until the quiz is passed: that's "no certificate yet", not an error.
  const cert = useApiData(
    validId && owned && hasQuiz && data ? paths.certificate(id) : null,
    () => getCertificate(id)
  );

  const viewedId = book?.id;
  useEffect(() => {
    if (viewedId !== undefined) track("view_book", { book_id: viewedId });
  }, [viewedId]);

  // DRF's "No Book matches the given query." isn't for customers: an
  // unknown book renders the branded 404 page instead.
  if (!validId || isNotFound(loadError)) notFound();

  if (loading && !book)
    return (
      <Container className="space-y-8">
        <Skeleton className="h-4 w-28" />
        <div className="grid gap-6 sm:grid-cols-[200px_1fr]">
          <Skeleton className="aspect-[3/4] w-full rounded-lg" />
          <div className="space-y-3">
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-5 w-1/4" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="mt-6 h-10 w-40" />
          </div>
        </div>
      </Container>
    );

  if (!book)
    return (
      <Container className="space-y-4">
        <LoadError
          message={
            loadError instanceof ApiError && loadError.status === 0
              ? loadError.message
              : "Couldn't load this book. Please try again."
          }
          onRetry={reload}
        />
        <Link href="/books" className={btnSecondary}>
          ← Back to store
        </Link>
      </Container>
    );

  const audioLength = formatDuration(book.audio_duration);
  const videoLength = formatDuration(book.video_duration);
  const related = book.related_books ?? [];
  const links = book.links ?? [];
  const rating = ratingLabel(book.average_rating, book.review_count);
  const readers = readersLabel(book.readers_count);
  const certificate = cert.data;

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
          priority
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

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <RatingStars value={book.average_rating} />
            {rating && <span className="text-sm text-zinc-500 dark:text-zinc-400">{rating}</span>}
            {readers && (
              <span className="text-sm text-zinc-500 dark:text-zinc-400">
                <span aria-hidden="true">👥</span> {readers}
              </span>
            )}
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            {book.category && (
              <Link
                href={`/books?category=${encodeURIComponent(book.category.slug)}`}
                aria-label={`More books in ${book.category.name}`}
              >
                <Badge tone="amber">{book.category.name}</Badge>
              </Link>
            )}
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

          {!book.is_owned && <WhatYouGet book={book} audioLength={audioLength} videoLength={videoLength} />}

          <div className="mt-6">
            {personalising ? (
              <Skeleton className="h-10 w-48" />
            ) : book.is_owned ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  {book.has_pdf && (
                    <Link href={`/read/${book.id}`} className={btnPrimary} {...ticketPrefetchProps(book.id, "pdf")}>
                      📖 Read
                    </Link>
                  )}
                  {book.has_audio && (
                    <Link href={`/listen/${book.id}`} className={btnSecondary} {...ticketPrefetchProps(book.id, "audio")}>
                      🎧 Listen
                    </Link>
                  )}
                  {book.has_video && (
                    <Link
                      href={`/watch/${book.id}`}
                      className={btnSecondary}
                      {...(book.video_url ? {} : ticketPrefetchProps(book.id, "video"))}
                    >
                      🎬 Watch fullscreen
                    </Link>
                  )}
                  {!book.has_pdf && !book.has_audio && !book.has_video && (
                    <p className="text-sm text-zinc-500 dark:text-zinc-400">
                      You own this, but no readable files have been uploaded yet.
                    </p>
                  )}
                </div>
                <OfflineToggle book={book} />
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
                <div className="flex flex-wrap items-start gap-2">
                  <BuyButton bookId={book.id} price={book.price} inStock={book.in_stock} />
                  {book.has_sample && book.has_pdf && (
                    <PeekButton book={book} className={btnSecondary}>
                      <span aria-hidden="true">👀</span> Read free sample
                      {book.sample_pages ? ` (${book.sample_pages} pages)` : ""}
                    </PeekButton>
                  )}
                  <WishlistButton book={book} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {book.is_owned && book.has_quiz && (
        <section
          aria-labelledby="quiz-heading"
          className={`${card} flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between`}
        >
          <div>
            <h2 id="quiz-heading" className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
              <span aria-hidden="true">🧠</span> Test what you learned
            </h2>
            <p className={`mt-1 text-sm ${muted}`}>
              Take a short quiz on this book, see the answers explained, and earn a certificate when you pass.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {certificate && (
              <Link href={certificate.verify_url_path} className={btnSecondary}>
                <span aria-hidden="true">🎓</span> My certificate
              </Link>
            )}
            <Link href={`/books/${book.id}/quiz`} className={btnPrimary}>
              {certificate ? "Retake the quiz" : "Take the quiz"}
            </Link>
          </div>
        </section>
      )}

      {(related.length > 0 || links.length > 0) && (
        <section aria-labelledby="further-heading" className="space-y-5">
          <h2 id="further-heading" className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
            Further learning
          </h2>
          <BookShelf title="Related books" subtitle="More to read on this topic" books={related} />
          <FurtherLinks links={links} />
        </section>
      )}

      <div className={`${card} p-6`}>
        <ReviewSection bookId={book.id} canReview={book.is_owned} />
      </div>
    </Container>
  );
}
