"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { getBook, isNotFound } from "@/lib/api";
import type { Book } from "@/lib/types";
import BookForm from "@/components/admin/BookForm";
import { BookStatusBadge } from "@/components/publisher/StatusBadge";
import { PageHeader } from "@/components/PageKit";
import { toast } from "@/lib/toast";
import { Alert, card, PageLoader } from "@/components/ui";

export default function EditBookPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = Number(params.id);

  const [book, setBook] = useState<Book | null>(null);
  const [error, setError] = useState<string | null>(null);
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
      <PageHeader
        title={<>Edit “{book.title}”</>}
        className="mt-1 !mb-4"
        actions={<BookStatusBadge published={book.is_published} />}
      />

      <div
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up p-6`}
      >
        <BookForm
          key={version}
          book={book}
          onSaved={(saved) => {
            toast(saved.is_published ? "Saved. Changes are live." : "Saved. The book is a draft (not in the store).", {
              tone: "success",
              action: { label: "View", href: `/books/${saved.id}` },
            });
            getBook(id)
              .then((fresh) => {
                setBook(fresh);
                setVersion((v) => v + 1);
              })
              .catch(() => {}); // the save itself succeeded; keep the form as is
            router.refresh();
          }}
        />
      </div>
    </div>
  );
}
