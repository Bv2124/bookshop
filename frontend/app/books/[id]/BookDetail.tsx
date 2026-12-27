"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ApiError, getBook, getCertificate, getToken, isNotFound, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { useAuth } from "@/lib/auth";
import { track } from "@/lib/analytics";
import { toast } from "@/lib/toast";
import { formatDuration, priceLabel, ratingLabel, readersLabel } from "@/lib/format";
import { storeUrlStore } from "@/lib/storeReturn";
import type { Book } from "@/lib/types";
import BookCard from "@/components/BookCard";
import BookCover from "@/components/BookCover";
import BuyButton from "@/components/BuyButton";
import RatingStars from "@/components/RatingStars";
import ReviewSection from "@/components/ReviewSection";
import FurtherLinks from "@/components/FurtherLinks";
import InlineVideo from "@/components/InlineVideo";
import OfflineToggle from "@/components/OfflineToggle";
import ContinueFormats from "@/components/media/ContinueFormats";
import PeekButton from "@/components/sample/PeekButton";
import WishlistButton, { saveToWishlist } from "@/components/WishlistButton";
import { FormatIcon, Icon, UI_ICON } from "@/components/FormatIcon";
import Container from "@/components/Container";
import Reveal from "@/components/Reveal";
import { Badge, btn, btnLink, btnPrimary, btnSecondary, card, LoadError, muted, Skeleton } from "@/components/ui";

const noopSubscribe = () => () => {};

/** "Read free sample": a secondary action, outlined in the accent so it is clearly
 *  different from Buy (filled) and from the wishlist heart (neutral icon). */
const btnSample = `${btn} border border-violet-300 bg-white text-violet-700 hover:bg-violet-50 dark:border-violet-700 dark:bg-zinc-900 dark:text-violet-300 dark:hover:bg-violet-950/40`;

/** Descriptions longer than this are clamped to five lines behind "Read more". */
const LONG_DESCRIPTION = 320;

/** What the purchase includes, as a plain list ("what you get"). The only place the
 *  formats are listed on the page (no duplicate badges). */
function WhatYouGet({ book, audioLength, videoLength }: { book: Book; audioLength: string; videoLength: string }) {
  const items = [
    book.has_pdf && {
      icon: <FormatIcon medium="read" />,
      name: "PDF to read online",
      detail: book.page_count ? `${book.page_count} pages` : "",
    },
    book.has_audio && { icon: <FormatIcon medium="listen" />, name: "Audiobook", detail: audioLength },
    book.has_video && { icon: <FormatIcon medium="watch" />, name: "Video", detail: videoLength },
    book.has_quiz && { icon: <Icon d={UI_ICON.quiz} />, name: "Quiz with a completion certificate", detail: "" },
  ].filter(Boolean) as { icon: React.ReactNode; name: string; detail: string }[];
  if (items.length === 0) return null;
  return (
    <div className="mt-4 border-t border-violet-200/70 pt-4 dark:border-violet-900/50">
      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">What you get</h3>
      <ul className="mt-2 space-y-1.5 text-sm text-zinc-700 dark:text-zinc-300">
        {items.map((it) => (
          <li key={it.name} className="flex items-center gap-2">
            <span className="text-violet-600 dark:text-violet-400">{it.icon}</span>
            <span>
              {it.name}
              {it.detail && <span className={muted}> · {it.detail}</span>}
            </span>
          </li>
        ))}
        <li className="flex items-center gap-2">
          <span className="text-violet-600 dark:text-violet-400">
            <Icon d={UI_ICON.infinity} />
          </span>
          <span>Yours to keep — read on any device, save for offline</span>
        </li>
      </ul>
    </div>
  );
}

/** Long descriptions are clamped to ~5 lines (progressive disclosure). */
function Description({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > LONG_DESCRIPTION || text.split("\n").length > 5;
  return (
    <section aria-labelledby="about-heading" className="mt-5">
      <h2 id="about-heading" className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
        About this book
      </h2>
      <p
        id="book-description"
        className={`mt-1 whitespace-pre-line text-zinc-600 dark:text-zinc-400 ${long && !open ? "line-clamp-5" : ""}`}
      >
        {text}
      </p>
      {long && (
        <button
          type="button"
          className={`${btnLink} -ml-2 mt-1`}
          aria-expanded={open}
          aria-controls="book-description"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? "Show less" : "Read more"}
        </button>
      )}
    </section>
  );
}

function SampleButton({ book, className }: { book: Book; className: string }) {
  return (
    <PeekButton book={book} className={className}>
      <Icon d={UI_ICON.eye} className="h-4 w-4" /> Read free sample
      {book.sample_pages ? ` (${book.sample_pages} pages)` : ""}
    </PeekButton>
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
  const { user } = useAuth();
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
  // Back to the exact store list (search, filters, page) the shopper came from.
  const storeHref = useSyncExternalStore(
    storeUrlStore.subscribe,
    storeUrlStore.getSnapshot,
    storeUrlStore.getServerSnapshot
  );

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

  // A guest who tapped the heart was sent to log in with ?wishlist=<id>: finish the
  // save they asked for once their own copy of the book has loaded.
  const intentHandled = useRef(false);
  useEffect(() => {
    if (intentHandled.current || !user || !data) return;
    const qs = new URLSearchParams(window.location.search);
    const wanted = qs.get("wishlist");
    if (!wanted) return;
    intentHandled.current = true;
    qs.delete("wishlist");
    const rest = qs.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
    if (Number(wanted) !== data.id) return;
    if (data.is_owned) toast("You already own this book — it's in your library.");
    else if (data.in_wishlist) toast("Already in your wishlist", { action: { label: "View", href: "/wishlist" } });
    else void saveToWishlist(data.id);
  }, [user, data]);

  // Mobile: a sticky price + Buy bar once the buy box has scrolled out of view.
  const buyRef = useRef<HTMLElement | null>(null);
  const [buyVisible, setBuyVisible] = useState(true);
  const showBuyBox = Boolean(book) && !owned && !personalising;
  useEffect(() => {
    const el = buyRef.current;
    if (!showBuyBox || !el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setBuyVisible(entry.isIntersecting), {
      rootMargin: "0px 0px -40px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [showBuyBox]);

  // DRF's "No Book matches the given query." isn't for customers: an
  // unknown book renders the branded 404 page instead.
  if (!validId || isNotFound(loadError)) notFound();

  if (loading && !book)
    return (
      <Container className="space-y-6">
        <Skeleton className="h-4 w-28" />
        <div className={`${card} grid grid-cols-[6.5rem_1fr] gap-6 p-5 sm:grid-cols-[200px_1fr] sm:p-6`}>
          <Skeleton className="aspect-[3/4] w-full rounded-lg" />
          <div className="space-y-3">
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-5 w-1/4" />
            <Skeleton className="mt-6 h-32 w-full rounded-xl" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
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
        <Link href={storeHref} className={btnSecondary}>
          ← Back to store
        </Link>
      </Container>
    );

  const audioLength = formatDuration(book.audio_duration);
  const videoLength = formatDuration(book.video_duration);
  const related = (book.related_books ?? []).filter((b) => b.id !== book.id).slice(0, 8);
  const links = book.links ?? [];
  const rating = ratingLabel(book.average_rating, book.review_count);
  const readers = readersLabel(book.readers_count);
  const certificate = cert.data;
  const free = Number(book.price) === 0;
  const hasSample = Boolean(book.has_sample && book.has_pdf);
  const price = priceLabel(book.price);

  return (
    <Container className={`space-y-6 ${showBuyBox ? "pb-24 sm:pb-0" : ""}`}>
      <Link href={storeHref} className={`${btnLink} anim-fade-up -ml-2 !text-zinc-500 dark:!text-zinc-400`}>
        ← Back to store
      </Link>

      {/* The book itself is one card, like the quiz, further-learning and review
          blocks below it, so the page reads as a single stack of matching panels.
          Phones: a small cover beside the title, so title, price and Buy come first. */}
      <div
        className={`${card} anim-fade-up grid grid-cols-[6.5rem_1fr] gap-x-4 gap-y-5 p-4 sm:grid-cols-[200px_1fr] sm:gap-x-6 sm:p-6`}
        style={{ animationDelay: "60ms" }}
      >
        <div className="sm:row-span-2">
          <BookCover
            src={book.cover_image}
            title={book.title}
            className="aspect-[3/4] w-full rounded-lg shadow-md ring-1 ring-black/5 dark:ring-white/10"
            priority
          />
        </div>

        <header className="min-w-0">
          <h1 className="text-xl font-bold text-zinc-900 sm:text-2xl dark:text-zinc-100">{book.title}</h1>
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
            {rating && (
              <a href="#reviews" className="text-sm text-zinc-500 hover:underline dark:text-zinc-400">
                {rating}
              </a>
            )}
            {readers && (
              <span className="inline-flex items-center gap-1 text-sm text-zinc-500 dark:text-zinc-400">
                <Icon d={UI_ICON.users} className="h-4 w-4" /> {readers}
              </span>
            )}
          </div>

          {(book.category || book.is_owned) && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {book.category && (
                <Link
                  href={`/books?category=${encodeURIComponent(book.category.slug)}`}
                  aria-label={`More books in ${book.category.name}`}
                >
                  <Badge tone="outline">{book.category.name}</Badge>
                </Link>
              )}
              {book.is_owned && <Badge tone="violet">In your library</Badge>}
            </div>
          )}
        </header>

        <div className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-2">
          {personalising ? (
            <Skeleton className="h-40 w-full rounded-xl" />
          ) : book.is_owned ? (
            <div className="space-y-4">
              <ContinueFormats book={book} />
              {(book.has_pdf || book.has_audio || book.has_video) && (
                <details className="group rounded-lg border border-zinc-200 bg-zinc-50/60 px-4 py-2 text-sm dark:border-zinc-800 dark:bg-zinc-950/40">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between py-1 font-medium text-zinc-700 dark:text-zinc-300">
                    Save for offline: read and listen without internet
                    <span className="text-zinc-400 transition-transform group-open:rotate-180" aria-hidden="true">⌄</span>
                  </summary>
                  <div className="pt-2">
                    <OfflineToggle book={book} />
                  </div>
                </details>
              )}
              {book.has_video && (
                <InlineVideo bookId={book.id} externalUrl={book.video_url} poster={book.cover_image} />
              )}
            </div>
          ) : (
            // The buy box: price once, the one violet Buy, the sample as a distinct
            // outline, the wishlist as a heart, and what the purchase includes.
            <section
              ref={buyRef}
              aria-label="Get this book"
              className="rounded-xl border border-violet-200 bg-violet-50/50 p-4 sm:p-5 dark:border-violet-900/60 dark:bg-violet-950/20"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-3xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100">{price}</p>
                  <p className={`mt-0.5 text-xs ${muted}`}>
                    {free ? "No payment needed — it goes straight to your library." : "One-time purchase · no subscription"}
                  </p>
                </div>
                <WishlistButton book={book} variant="icon" />
              </div>
              <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <BuyButton
                  bookId={book.id}
                  price={book.price}
                  inStock={book.in_stock}
                  showPrice={false}
                  buttonClassName="w-full sm:w-auto sm:min-w-44"
                />
                {hasSample && <SampleButton book={book} className={`${btnSample} min-h-12 sm:min-h-12`} />}
              </div>
              <WhatYouGet book={book} audioLength={audioLength} videoLength={videoLength} />
            </section>
          )}

          {book.description && <Description text={book.description} />}
        </div>
      </div>

      {book.is_owned && book.has_quiz && (
        <section
          aria-labelledby="quiz-heading"
          style={{ animationDelay: "120ms" }}
          className={`${card} anim-fade-up flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between`}
        >
          <div>
            <h2 id="quiz-heading" className="flex items-center gap-2 text-lg font-bold text-zinc-900 dark:text-zinc-100">
              <Icon d={UI_ICON.quiz} className="h-5 w-5 text-violet-600 dark:text-violet-400" /> Test what you learned
            </h2>
            <p className={`mt-1 text-sm ${muted}`}>
              Take a short quiz on this book, see the answers explained, and earn a certificate when you pass.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {certificate && (
              <Link href={certificate.verify_url_path} className={btnSecondary}>
                My certificate
              </Link>
            )}
            <Link href={`/books/${book.id}/quiz`} className={btnPrimary}>
              {certificate ? "Retake the quiz" : "Take the quiz"}
            </Link>
          </div>
        </section>
      )}

      {links.length > 0 && (
        <Reveal>
          <section aria-labelledby="further-heading" className={`${card} space-y-4 p-6`}>
            <h2 id="further-heading" className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
              Further learning
            </h2>
            <FurtherLinks links={links} />
          </section>
        </Reveal>
      )}

      <Reveal>
        <div id="reviews" className={`${card} scroll-mt-24 p-6`}>
          <ReviewSection bookId={book.id} canReview={book.is_owned} />
        </div>
      </Reveal>

      {/* The page ends on somewhere to go next (peak-end), not on the reviews. */}
      {related.length > 0 ? (
        <section aria-labelledby="related-heading" className={`${card} p-5 sm:p-6`}>
          <h2 id="related-heading" className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
            More like this
          </h2>
          <p className={`mt-0.5 text-sm ${muted}`}>More to read on this topic</p>
          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {related.map((b) => (
              <div key={b.id} className="flex">
                <BookCard book={b} />
              </div>
            ))}
          </div>
        </section>
      ) : (
        showBuyBox && (
          <section
            aria-labelledby="end-cta-heading"
            className={`${card} flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between`}
          >
            <div>
              <h2 id="end-cta-heading" className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                Ready to start {book.title}?
              </h2>
              <p className={`mt-1 text-sm ${muted}`}>
                {free ? "Free — add it to your library and start now." : `${price}, yours to keep on every device.`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {hasSample && <SampleButton book={book} className={btnSample} />}
              <BuyButton
                bookId={book.id}
                price={book.price}
                inStock={book.in_stock}
                label={free ? "Add it to my library" : `Buy now · ${price}`}
              />
            </div>
          </section>
        )
      )}

      {/* Phones: price + Buy stay one tap away once the buy box scrolls off. */}
      {showBuyBox && !buyVisible && (
        <div
          className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] backdrop-blur sm:hidden dark:border-zinc-800 dark:bg-zinc-900/95"
          role="region"
          aria-label="Buy this book"
        >
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{book.title}</p>
              <p className="text-lg font-bold tabular-nums text-zinc-900 dark:text-zinc-100">{price}</p>
            </div>
            {hasSample && (
              <PeekButton
                book={book}
                className={`${btnSample} !min-h-12 w-12 !px-0`}
              >
                <Icon d={UI_ICON.eye} className="h-5 w-5" />
                <span className="sr-only">Read free sample</span>
              </PeekButton>
            )}
            <BuyButton bookId={book.id} price={book.price} inStock={book.in_stock} showPrice={false} />
          </div>
        </div>
      )}
    </Container>
  );
}
