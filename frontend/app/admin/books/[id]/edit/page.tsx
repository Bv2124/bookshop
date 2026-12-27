"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { getBook, isNotFound } from "@/lib/api";
import type { Book } from "@/lib/types";
import BookForm from "@/components/admin/BookForm";
import { PageHeader } from "@/components/PageKit";
import { Alert, card, PageLoader } from "@/components/ui";

export default function EditBookPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = Number(params.id);

  const [book, setBook] = useState<Book | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // Bumped after each save so BookForm remounts from the fresh book: the file
  // inputs clear (no re-upload on the next save) and "uploaded ✓" updates.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    getBook(id)
      .then(setBook)
      .catch((err) =>
        setError(isNotFound(err) ? "Book not found." : "Couldn't load that book.")
      );
  }, [id]);

  if (error) return <Alert>{error}</Alert>;
  if (!book)
    return (
      <PageLoader />
    );

  return (
    <div className="max-w-3xl">
      <Link
        href="/admin/books"
        className="anim-fade-up inline-block text-sm text-zinc-500 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
      >
        ← Back to books
      </Link>
      <PageHeader title={<>Edit “{book.title}”</>} className="mt-1 !mb-4" />

      {saved && (
        <div className="anim-pop mb-4">
          <Alert kind="info">Saved. Changes are live.</Alert>
        </div>
      )}

      <div
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up p-6 transition-shadow duration-300 hover:shadow-md`}
      >
        <BookForm
          key={version}
          book={book}
          onSaved={() => {
            setSaved(true);
            getBook(id)
              .then((fresh) => {
                setBook(fresh);
                setVersion((v) => v + 1);
              })
              .catch(() => {}); // the save itself succeeded; keep the form as is
            router.refresh();
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      </div>
    </div>
  );
}
