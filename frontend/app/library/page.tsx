"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getLibrary } from "@/lib/api";
import type { LibraryEntry } from "@/lib/types";
import ProtectedRoute from "@/components/ProtectedRoute";
import BookCover from "@/components/BookCover";
import ProgressBar from "@/components/ProgressBar";
import Container from "@/components/Container";
import { Alert, btnPrimary, btnSecondary, card, Spinner } from "@/components/ui";

function LibraryContent() {
  const [entries, setEntries] = useState<LibraryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getLibrary()
      .then(setEntries)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading)
    return (
      <div className="flex items-center gap-2 py-12 text-zinc-500">
        <Spinner /> Loading your library…
      </div>
    );

  if (error) return <Alert>{error}</Alert>;

  if (entries.length === 0)
    return (
      <div className={`${card} p-10 text-center`}>
        <p className="text-zinc-500">Your library is empty.</p>
        <Link href="/books" className={`${btnPrimary} mt-4`}>
          Browse the store
        </Link>
      </div>
    );

  return (
    <div className="space-y-4">
      {entries.map(({ book, progress }) => {
        const pct = progress?.percent ?? 0;
        const started = pct > 0;
        return (
          <div key={book.id} className={`${card} flex gap-4 p-4`}>
            <Link href={`/books/${book.id}`} className="shrink-0">
              <BookCover
                src={book.cover_image}
                title={book.title}
                className="h-32 w-24 rounded-md"
              />
            </Link>
            <div className="flex min-w-0 flex-1 flex-col">
              <Link
                href={`/books/${book.id}`}
                className="font-semibold text-zinc-900 hover:underline"
              >
                {book.title}
              </Link>
              <p className="text-sm text-zinc-500">{book.author_name}</p>

              <div className="mt-3 max-w-sm">
                <ProgressBar percent={pct} />
                {progress?.last_page ? (
                  <p className="mt-1 text-xs text-zinc-400">
                    Last on page {progress.last_page}
                  </p>
                ) : null}
              </div>

              <div className="mt-auto flex flex-wrap gap-2 pt-3">
                {book.has_pdf && (
                  <Link href={`/read/${book.id}`} className={btnPrimary}>
                    {started ? "📖 Continue reading" : "📖 Start reading"}
                  </Link>
                )}
                {book.has_audio && (
                  <Link href={`/listen/${book.id}`} className={btnSecondary}>
                    🎧 Listen
                  </Link>
                )}
                {book.has_video && (
                  <Link href={`/watch/${book.id}`} className={btnSecondary}>
                    🎬 Watch
                  </Link>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function LibraryPage() {
  return (
    <ProtectedRoute>
      <Container className="space-y-5">
        <h1 className="text-2xl font-bold text-zinc-900">My Library</h1>
        <LibraryContent />
      </Container>
    </ProtectedRoute>
  );
}
