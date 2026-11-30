"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { getBook, isNotFound } from "@/lib/api";
import type { Book } from "@/lib/types";
import BookForm from "@/components/admin/BookForm";
import { Alert, card, Spinner } from "@/components/ui";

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
      <div className="flex justify-center py-20 text-zinc-400">
        <Spinner />
      </div>
    );

  return (
    <div className="max-w-3xl">
      <div className="mb-5">
        <Link href="/admin/books" className="text-sm text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100">
          ← Back to books
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-zinc-900 dark:text-zinc-100">Edit “{book.title}”</h1>
      </div>

      {saved && (
        <div className="mb-4">
          <Alert kind="info">Saved. Changes are live.</Alert>
        </div>
      )}

      <div className={`${card} p-6`}>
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
