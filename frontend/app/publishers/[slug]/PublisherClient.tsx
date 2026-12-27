"use client";

import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublisher, isNotFound, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { friendlyError } from "@/lib/errors";
import Container from "@/components/Container";
import BookCard from "@/components/BookCard";
import PublisherLogo from "@/components/publisher/PublisherLogo";
import { BookGridSkeleton } from "@/components/Skeletons";
import type { PublisherPublic } from "@/lib/types";
import { btnLink, btnSecondary, card, LoadError, muted, Skeleton } from "@/components/ui";

export default function PublisherClient({
  slug,
  initialPublisher,
}: {
  slug: string;
  initialPublisher?: PublisherPublic;
}) {
  const { data: live, error: loadError, loading: liveLoading, reload } = useApiData(
    paths.publisher(slug),
    () => getPublisher(slug)
  );
  const publisher = live ?? initialPublisher;
  const loading = liveLoading && !initialPublisher;

  if (isNotFound(loadError) && !initialPublisher) notFound();

  if (loadError && !publisher)
    return (
      <Container className="space-y-4">
        <LoadError message={friendlyError(loadError, "Couldn't load this publisher.")} onRetry={reload} />
        <Link href="/publishers" className={btnSecondary}>← All publishers</Link>
      </Container>
    );
  if (loading || !publisher)
    return (
      <Container className="space-y-6">
        <div className="flex gap-5">
          <Skeleton className="h-24 w-24 shrink-0 rounded-xl" />
          <div className="flex-1 space-y-3">
            <Skeleton className="h-8 w-1/2" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </div>
        <BookGridSkeleton count={4} />
      </Container>
    );

  const safeSite = /^https?:\/\//i.test(publisher.website) ? publisher.website : "";

  return (
    <Container className="space-y-6">
      <Link href="/publishers" className={`${btnLink} group -ml-2 !text-zinc-500 dark:!text-zinc-400`}>
        <span className="inline-block transition-transform duration-200 group-hover:-translate-x-1">←</span> All publishers
      </Link>

      {/* The publisher's details sit in the same card shell as the rest of the site. */}
      <header
        className={`${card} anim-fade-up flex flex-col gap-5 p-6 transition-shadow duration-300 hover:shadow-md sm:flex-row sm:items-start`}
      >
        <PublisherLogo
          src={publisher.logo}
          name={publisher.display_name}
          className="anim-pop h-24 w-24 shrink-0 rounded-xl text-4xl"
          priority
        />
        <div className="min-w-0">
          <h1 className="text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">{publisher.display_name}</h1>
          <p className={`mt-1 text-sm ${muted}`}>
            {publisher.book_count} {publisher.book_count === 1 ? "book" : "books"} on Vaasi
            {safeSite && (
              <>
                {" · "}
                <a href={safeSite} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">
                  Website
                </a>
              </>
            )}
          </p>
          {publisher.bio && (
            <p className="mt-3 max-w-2xl whitespace-pre-line text-zinc-700 dark:text-zinc-300">{publisher.bio}</p>
          )}
        </div>
      </header>

      <section aria-labelledby="pub-books">
        <h2
          id="pub-books"
          className="anim-fade-up mb-4 text-xl font-bold text-zinc-900 dark:text-zinc-100"
          style={{ animationDelay: "80ms" }}
        >
          Books
        </h2>
        {publisher.books.length === 0 ? (
          <p className={`${card} anim-fade-up py-12 text-center text-sm ${muted}`} style={{ animationDelay: "120ms" }}>No books are live right now.</p>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
            {publisher.books.map((b, n) => (
              <div
                key={b.id}
                className={`flex ${n < 12 ? "anim-fade-up" : ""}`}
                style={n < 12 ? { animationDelay: `${n * 12}ms` } : undefined}
              >
                {/* The shared card at fluid width, so every column is the same size. */}
                <BookCard book={b} priority={n < 4} />
              </div>
            ))}
          </div>
        )}
      </section>
    </Container>
  );
}
