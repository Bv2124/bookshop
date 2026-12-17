"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { notFound, useParams } from "next/navigation";
import { getPublisher, isNotFound } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import type { PublisherPublic } from "@/lib/types";
import Container from "@/components/Container";
import ShelfCard from "@/components/ShelfCard";
import PublisherLogo from "@/components/publisher/PublisherLogo";
import { Alert, btnSecondary, muted, PageLoader } from "@/components/ui";

export default function PublisherProfilePage() {
  const { slug } = useParams<{ slug: string }>();
  const [publisher, setPublisher] = useState<PublisherPublic | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getPublisher(slug)
      .then(setPublisher)
      .catch((err) =>
        isNotFound(err) ? setMissing(true) : setError(friendlyError(err, "Couldn't load this publisher."))
      );
  }, [slug]);

  if (missing) notFound();

  if (error)
    return (
      <Container className="space-y-4">
        <Alert>{error}</Alert>
        <Link href="/publishers" className={btnSecondary}>← All publishers</Link>
      </Container>
    );
  if (!publisher)
    return (
      <Container>
        <PageLoader />
      </Container>
    );

  const safeSite = /^https?:\/\//i.test(publisher.website) ? publisher.website : "";

  return (
    <Container className="space-y-8">
      <Link href="/publishers" className={`text-sm ${muted} hover:underline`}>← All publishers</Link>

      <header className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <PublisherLogo src={publisher.logo} name={publisher.display_name} className="h-24 w-24 shrink-0 rounded-xl text-4xl" />
        <div>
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
        <h2 id="pub-books" className="mb-4 text-xl font-bold text-zinc-900 dark:text-zinc-100">Books</h2>
        {publisher.books.length === 0 ? (
          <p className={`text-sm ${muted}`}>No books are live right now.</p>
        ) : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4">
            {publisher.books.map((b) => (
              <div key={b.id} className="flex [&>a]:w-full">
                <ShelfCard book={b} />
              </div>
            ))}
          </div>
        )}
      </section>
    </Container>
  );
}
