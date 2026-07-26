"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getLibrary, getMyCollections } from "@/lib/api";
import type { Collection, LibraryEntry } from "@/lib/types";
import ProtectedRoute from "@/components/ProtectedRoute";
import BookCover from "@/components/BookCover";
import CollectionCard from "@/components/CollectionCard";
import ProgressBar from "@/components/ProgressBar";
import Container from "@/components/Container";
import { Alert, btnPrimary, btnSecondary, card, Spinner } from "@/components/ui";

type Tab = "books" | "collections";

function BooksTab() {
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
      <div className="flex items-center gap-2 py-12 text-zinc-500 dark:text-zinc-400">
        <Spinner /> Loading your books…
      </div>
    );
  if (error) return <Alert>{error}</Alert>;
  if (entries.length === 0)
    return (
      <div className={`${card} p-10 text-center`}>
        <p className="text-zinc-500 dark:text-zinc-400">You don&apos;t own any books yet.</p>
        <Link href="/books" className={`${btnPrimary} mt-4`}>Browse the store</Link>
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
              <BookCover src={book.cover_image} title={book.title} className="h-32 w-24 rounded-md" />
            </Link>
            <div className="flex min-w-0 flex-1 flex-col">
              <Link href={`/books/${book.id}`} className="font-semibold text-zinc-900 dark:text-zinc-100 hover:underline">
                {book.title}
              </Link>
              <p className="text-sm text-zinc-500 dark:text-zinc-400">{book.author_name}</p>
              <div className="mt-3 max-w-sm">
                <ProgressBar percent={pct} />
                {progress?.last_page ? (
                  <p className="mt-1 text-xs text-zinc-400">Last on page {progress.last_page}</p>
                ) : null}
              </div>
              <div className="mt-auto flex flex-wrap gap-2 pt-3">
                {book.has_pdf && (
                  <Link href={`/read/${book.id}`} className={btnPrimary}>
                    {started ? "📖 Continue reading" : "📖 Start reading"}
                  </Link>
                )}
                {book.has_audio && (
                  <Link href={`/listen/${book.id}`} className={btnSecondary}>🎧 Listen</Link>
                )}
                {book.has_video && (
                  <Link href={`/watch/${book.id}`} className={btnSecondary}>🎬 Watch</Link>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CollectionsTab() {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getMyCollections()
      .then(setCollections)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading)
    return (
      <div className="flex items-center gap-2 py-12 text-zinc-500 dark:text-zinc-400">
        <Spinner /> Loading your collections…
      </div>
    );
  if (error) return <Alert>{error}</Alert>;
  if (collections.length === 0)
    return (
      <div className={`${card} p-10 text-center`}>
        <p className="text-zinc-500 dark:text-zinc-400">You haven&apos;t bought any collections yet.</p>
        <Link href="/collections" className={`${btnPrimary} mt-4`}>Browse collections</Link>
      </div>
    );

  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {collections.map((c) => (
        <CollectionCard key={c.id} collection={c} />
      ))}
    </div>
  );
}

function LibraryTabs() {
  const [tab, setTab] = useState<Tab>("books");
  const tabs: { key: Tab; label: string }[] = [
    { key: "books", label: "📚 Books" },
    { key: "collections", label: "🗂️ Collections" },
  ];
  return (
    <>
      <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${
              tab === t.key ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-sm" : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-900"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="mt-5">
        {tab === "books" ? <BooksTab /> : <CollectionsTab />}
      </div>
    </>
  );
}

export default function LibraryPage() {
  return (
    <ProtectedRoute>
      <Container className="space-y-5">
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">My Library</h1>
        <LibraryTabs />
      </Container>
    </ProtectedRoute>
  );
}
