"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getMyBook, isNotFound } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import type { PublisherBook } from "@/lib/types";
import PublisherBookForm from "@/components/publisher/PublisherBookForm";
import { PageHeader } from "@/components/PageKit";
import { Alert, card, PageLoader } from "@/components/ui";

export default function EditPublisherBookPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [book, setBook] = useState<PublisherBook | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getMyBook(Number(id))
      .then(setBook)
      .catch((err) =>
        setError(isNotFound(err) ? "Book not found." : friendlyError(err, "Couldn't load this book."))
      );
  }, [id]);

  if (error) return <Alert>{error}</Alert>;
  if (!book) return <PageLoader />;

  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader className="!mb-2" title={<>Edit “{book.title}”</>} />
      <div
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up p-6 transition-shadow duration-300 hover:shadow-md`}
      >
        <PublisherBookForm
          book={book}
          onDone={(saved, submitted) =>
            submitted ? router.push("/publisher/books?saved=submitted") : setBook(saved)
          }
        />
      </div>
    </div>
  );
}
