"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getMyBook, isNotFound } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import type { PublisherBook } from "@/lib/types";
import PublisherBookForm from "@/components/publisher/PublisherBookForm";
import { PageHeader } from "@/components/PageKit";
import { PublisherBookStatusBadge } from "@/components/publisher/StatusBadge";
import { Alert, card, muted, PageLoader } from "@/components/ui";

export default function EditPublisherBookPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [book, setBook] = useState<PublisherBook | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumped after each save so the form remounts from the fresh book (file inputs
  // clear, "uploaded ✓" updates, the unsaved-changes baseline resets).
  const [version, setVersion] = useState(0);

  useEffect(() => {
    getMyBook(Number(id))
      .then(setBook)
      .catch((err) =>
        setError(isNotFound(err) ? "Book not found." : friendlyError(err, "Couldn't load this book."))
      );
  }, [id]);

  const back = (
    <Link
      href="/publisher/books"
      className={`anim-fade-up inline-flex min-h-11 items-center text-sm ${muted} transition-colors hover:text-zinc-900 dark:hover:text-zinc-100 sm:min-h-0`}
    >
      ← My books
    </Link>
  );

  if (error) return <div className="space-y-4">{back}<Alert>{error}</Alert></div>;
  if (!book) return <PageLoader />;

  return (
    <div className="max-w-3xl space-y-4">
      {back}
      <PageHeader
        className="!mb-2"
        title={
          <span className="flex flex-wrap items-center gap-2">
            Edit “{book.title}” <PublisherBookStatusBadge book={book} />
          </span>
        }
      />
      <div
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up p-6`}
      >
        <PublisherBookForm
          key={version}
          book={book}
          onDone={(saved, submitted) => {
            if (submitted) {
              router.push("/publisher/books?saved=submitted");
              return;
            }
            setBook(saved);
            setVersion((v) => v + 1);
          }}
        />
      </div>
    </div>
  );
}
