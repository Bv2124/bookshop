"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { notFound, useRouter } from "next/navigation";
import { ApiError, getCollection, getLibrary, getMyCollections, getToken, isNotFound, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { useAuth } from "@/lib/auth";
import { formatPrice } from "@/lib/format";
import { resumeMedium, MEDIA } from "@/lib/resume";
import Container from "@/components/Container";
import BookCard from "@/components/BookCard";
import ProgressBar from "@/components/ProgressBar";
import { FORMAT_ICON, FORMAT_VERB, FormatIcon, Icon, UI_ICON } from "@/components/FormatIcon";
import type { Collection } from "@/lib/types";
import { Badge, btnCta, btnLink, btnSecondary, card, LoadError, muted, Skeleton } from "@/components/ui";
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

  // Reading progress (signed-in readers who can open something here): the
  // server's roll-up for the bar, and the library for per-book markers.
  const canRead = Boolean(
    user && collection && (collection.is_owned || (collection.books ?? []).some((b) => b.is_owned))
  );
  const mine = useApiData(canRead ? paths.myCollections() : null, getMyCollections);
  const libraryOpts = { page_size: 50, ordering: "recent" };
  const library = useApiData(canRead ? paths.library(libraryOpts) : null, () => getLibrary(libraryOpts));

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
  // "Complete the collection": the server prorates the bundle by the books this
  // reader already owns (price_for_you) and checkout charges exactly that.
  const alreadyOwned = canBuyBundle ? (collection.owned_count ?? 0) : 0;
  const priceForYou = collection.price_for_you ?? collection.price;
  const ownsEveryBook = canBuyBundle && alreadyOwned > 0 && Number(priceForYou) <= 0;
  const completing = canBuyBundle && alreadyOwned > 0 && !ownsEveryBook && Number(priceForYou) < price;
  const stillMissing = Math.max(0, books.length - alreadyOwned);
  // What the bundle saves against buying every book on its own (display only).
  const separately = books.reduce((sum, b) => sum + (Number(b.price) || 0), 0);
  const saving = canBuyBundle && !completing && separately > price ? separately - price : 0;
  const savingPct = saving > 0 ? Math.round((saving / separately) * 100) : 0;

  // Per-book progress from the library, and the roll-up (server's when available).
  const progressByBook = new Map((library.data?.results ?? []).map((e) => [e.book.id, e] as const));
  const readable = books.filter((b) => b.is_owned || collection.is_owned);
  const rollup =
    mine.data?.find((c) => c.slug === collection.slug)?.my_progress ??
    (library.data && readable.length > 0
      ? (() => {
          const pcts = books.map((b) => progressByBook.get(b.id)?.progress?.percent ?? 0);
          return {
            total: books.length,
            started: pcts.filter((p) => p > 0).length,
            finished: pcts.filter((p) => p >= 100).length,
            percent: pcts.reduce((a, p) => a + p, 0) / Math.max(1, pcts.length),
          };
        })()
      : null);

  return (
    <Container className="space-y-6">
      <Link href="/collections" className={`${btnLink} anim-fade-up -ml-2 !text-zinc-500 dark:!text-zinc-400`}>
        ← All collections
      </Link>

      {/* Header */}
      <header className={`${card} anim-fade-up overflow-hidden`} style={{ animationDelay: "60ms" }}>
        <div className="grid grid-cols-[6.5rem_1fr] gap-x-4 gap-y-5 p-4 sm:grid-cols-[200px_1fr] sm:gap-6 sm:p-6">
          <div className="overflow-hidden rounded-xl shadow-md ring-1 ring-black/5 sm:row-span-2 dark:ring-white/10">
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
              <div className="flex aspect-[3/4] w-full items-center justify-center bg-gradient-to-br from-indigo-500 to-purple-600 text-white/90" aria-hidden="true">
                <Icon d={FORMAT_ICON.read} className="h-12 w-12" />
              </div>
            )}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {collection.is_open && <Badge tone="green">Free to read</Badge>}
              {collection.is_owned && !collection.is_open && <Badge tone="violet">Owned</Badge>}
              <Badge tone="zinc">{collection.book_count} books</Badge>
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-100">
              {collection.title}
            </h1>
            {collection.tagline && (
              <p className="mt-1 text-base text-zinc-600 sm:text-lg dark:text-zinc-400">{collection.tagline}</p>
            )}
          </div>

          <div className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-2">
            {collection.description && (
              <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                {collection.description}
              </p>
            )}

            {rollup && rollup.total > 0 && (
              <div className="mt-4 max-w-md">
                <ProgressBar percent={rollup.percent} label="Collection progress" />
                <p className={`mt-1 text-xs ${muted}`}>
                  {rollup.finished} of {rollup.total} finished
                  {rollup.started > rollup.finished && ` · ${rollup.started - rollup.finished} in progress`}
                </p>
              </div>
            )}

            <div className="mt-5">
              {personalising ? (
                <Skeleton className="h-12 w-64" />
              ) : collection.is_open ? (
                <p className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                  <Icon d={UI_ICON.check} /> All {collection.book_count} books are free — open any book below.
                </p>
              ) : collection.is_owned ? (
                <p className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                  <Icon d={UI_ICON.check} /> You own this collection — read any book below.
                </p>
              ) : ownsEveryBook ? (
                <p className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                  <Icon d={UI_ICON.check} /> You already own every book in this collection — read any book below.
                </p>
              ) : canBuyBundle ? (
                // The bundle "buy box": price, the saving, one violet button.
                <div className="rounded-xl border border-violet-200 bg-violet-50/50 p-4 dark:border-violet-900/60 dark:bg-violet-950/20">
                  {completing && (
                    <p className="text-sm font-semibold text-violet-800 dark:text-violet-300">
                      Complete the collection · {formatPrice(priceForYou)}{" "}
                      <span className={`font-normal ${muted}`}>(you already own {alreadyOwned})</span>
                    </p>
                  )}
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-3xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatPrice(priceForYou)}
                    </span>
                    {completing && (
                      <span className={`text-sm line-through ${muted}`}>
                        <span className="sr-only">Full bundle price: </span>
                        {formatPrice(collection.price)}
                      </span>
                    )}
                    {saving > 0 && (
                      <>
                        <span className={`text-sm line-through ${muted}`}>
                          <span className="sr-only">Bought separately: </span>
                          {formatPrice(separately)}
                        </span>
                        <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-sm font-semibold text-white dark:bg-emerald-500 dark:text-zinc-950">
                          Save {formatPrice(saving)} ({savingPct}%)
                        </span>
                      </>
                    )}
                  </div>
                  <p className={`mt-1 text-xs ${muted}`}>
                    {completing
                      ? `You only pay for the ${stillMissing} book${stillMissing === 1 ? "" : "s"} you don't have yet`
                      : `All ${collection.book_count} books, yours to keep · or buy books one by one below`}
                  </p>
                  <button type="button" onClick={buyBundle} className={`${btnCta} mt-3 w-full sm:w-auto`}>
                    {completing ? "Complete the collection" : "Buy the whole collection"}
                  </button>
                </div>
              ) : (
                <p className={`text-sm ${muted}`}>Buy any book below individually.</p>
              )}
            </div>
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
        <h2 id="collection-books-heading" className="mb-4 text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          In this collection
        </h2>
        {books.length === 0 ? (
          <p className={`text-sm ${muted}`}>No books in this collection yet.</p>
        ) : (
          <ol className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {books.map((book, i) => {
              const canOpen = book.is_owned || collection.is_owned;
              const entry = progressByBook.get(book.id);
              const pct = entry?.progress?.percent ?? 0;
              const finished = pct >= 100;
              const started = pct > 0 && !finished;
              const medium = canOpen ? resumeMedium({ book, progress: entry?.progress ?? null }) : null;
              const open = medium ? MEDIA[medium] : null;
              return (
                <li
                  key={book.id}
                  className={`flex ${i < 12 ? "anim-fade-up" : ""}`}
                  style={i < 12 ? { animationDelay: `${120 + i * 12}ms` } : undefined}
                >
                  <BookCard
                    book={book}
                    priority={i < 4}
                    coverBadge={
                      <span className="flex items-center gap-1">
                        <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-zinc-900/85 px-1.5 text-xs font-semibold text-white">
                          <span className="sr-only">Book </span>
                          {i + 1}
                        </span>
                        {finished && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white">
                            <Icon d={UI_ICON.check} className="h-3 w-3" /> Finished
                          </span>
                        )}
                        {started && (
                          <span className="rounded-full bg-amber-400 px-2 py-1 text-[11px] font-semibold text-zinc-900">
                            {Math.round(pct)}% read
                          </span>
                        )}
                      </span>
                    }
                    priceOverride={
                      canOpen ? (
                        <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Included</span>
                      ) : undefined
                    }
                    footer={
                      open && medium ? (
                        <Link
                          href={`${open.href}/${book.id}`}
                          className={`${btnSecondary} mt-2 w-full`}
                          aria-label={`${started ? open.resume : open.start}: ${book.title}`}
                        >
                          <FormatIcon medium={medium} className="h-4 w-4" />
                          {started ? "Continue" : FORMAT_VERB[medium]}
                        </Link>
                      ) : undefined
                    }
                  />
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </Container>
  );
}
