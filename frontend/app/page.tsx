"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { getLibrary, listBooks } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Book, LibraryEntry } from "@/lib/types";
import BookShelf from "@/components/BookShelf";
import BookCover from "@/components/BookCover";
import CollectionBrochure from "@/components/CollectionBrochure";
import RatingStars from "@/components/RatingStars";
import { Spinner } from "@/components/ui";

const NEWS = [
  {
    tag: "New",
    title: "Audiobooks have arrived",
    text: "Listen on the go — your position syncs automatically.",
    gradient: "from-indigo-500 to-purple-600",
    icon: "🎧",
  },
  {
    tag: "Feature",
    title: "Highlights & notes",
    text: "Mark up any page and find all your notes in one place.",
    gradient: "from-emerald-500 to-teal-600",
    icon: "🖍",
  },
  {
    tag: "Comfort",
    title: "Light, sepia & dark",
    text: "Read comfortably day or night with reader themes.",
    gradient: "from-amber-500 to-rose-600",
    icon: "🌙",
  },
  {
    tag: "Reader",
    title: "Pick up where you left off",
    text: "Every book remembers your last page and timestamp.",
    gradient: "from-sky-500 to-blue-600",
    icon: "🔖",
  },
];

export default function Home() {
  const { user } = useAuth();
  const [books, setBooks] = useState<Book[]>([]);
  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    listBooks({ ordering: "-created_at" })
      .then((d) => setBooks(d.results))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (user) getLibrary().then(setLibrary).catch(() => {});
    else setLibrary([]);
  }, [user]);

  const shelves = useMemo(() => {
    const topRated = [...books]
      .filter((b) => b.average_rating != null)
      .sort((a, b) => (b.average_rating ?? 0) - (a.average_rating ?? 0));
    const continueBooks = library
      .filter((e) => (e.progress?.percent ?? 0) > 0)
      .map((e) => e.book);
    return {
      newArrivals: books,
      topRated,
      audiobooks: books.filter((b) => b.has_audio),
      ebooks: books.filter((b) => b.has_pdf),
      videos: books.filter((b) => b.has_video),
      continueBooks,
    };
  }, [books, library]);

  const featured = shelves.topRated[0] ?? books[0] ?? null;

  return (
    <div className="min-h-screen bg-gradient-to-b from-violet-50 via-white to-zinc-50 text-zinc-900 dark:from-[#1c1430] dark:via-zinc-950 dark:to-black dark:text-white">
      {/* ===== Hero ===== */}
      <section className="relative overflow-hidden">
        {/* Blurred cover backdrop */}
        {featured?.cover_image && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={featured.cover_image}
            alt=""
            aria-hidden
            className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-15 blur-2xl dark:opacity-20"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-white via-white/60 to-transparent dark:from-zinc-950 dark:via-zinc-950/60 dark:to-transparent" />

        <div className="relative mx-auto max-w-6xl px-4 py-16 sm:py-24">
          <div className="grid items-center gap-10 sm:grid-cols-[1fr_auto]">
            <div>
              <span className="inline-flex items-center rounded-full bg-violet-600/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-violet-700 ring-1 ring-violet-600/20 dark:bg-white/10 dark:text-emerald-300 dark:ring-white/15">
                ✨ Read & listen, anywhere
              </span>
              <h1 className="mt-4 text-4xl font-extrabold leading-tight sm:text-6xl">
                Your books.
                <br />
                <span className="bg-gradient-to-r from-violet-600 to-indigo-500 bg-clip-text text-transparent dark:from-emerald-300 dark:to-sky-400">
                  On every device.
                </span>
              </h1>
              <p className="mt-4 max-w-md text-lg text-zinc-600 dark:text-zinc-300">
                Buy once, then read the PDF or listen to the audiobook online —
                with bookmarks, highlights, and progress saved to your account.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Link
                  href="/books"
                  className="rounded-full bg-zinc-900 px-6 py-3 font-semibold text-white transition-transform hover:scale-105 dark:bg-white dark:text-zinc-900"
                >
                  Browse the store
                </Link>
                {!user && (
                  <Link
                    href="/register"
                    className="rounded-full border border-zinc-300 px-6 py-3 font-semibold text-zinc-800 hover:bg-zinc-900/5 dark:border-white/30 dark:text-white dark:hover:bg-white/10"
                  >
                    Create free account
                  </Link>
                )}
                {user && (
                  <Link
                    href="/library"
                    className="rounded-full border border-zinc-300 px-6 py-3 font-semibold text-zinc-800 hover:bg-zinc-900/5 dark:border-white/30 dark:text-white dark:hover:bg-white/10"
                  >
                    My Library
                  </Link>
                )}
              </div>
            </div>

            {/* Featured book card */}
            {featured && (
              <Link
                href={`/books/${featured.id}`}
                className="group mx-auto w-56 shrink-0"
              >
                <div className="overflow-hidden rounded-2xl shadow-2xl ring-1 ring-zinc-900/10 transition-transform duration-300 group-hover:-translate-y-2 group-hover:rotate-1 dark:ring-white/10">
                  <BookCover
                    src={featured.cover_image}
                    title={featured.title}
                    className="aspect-[3/4] w-full"
                  />
                </div>
                <div className="mt-3 text-center">
                  <p className="text-xs uppercase tracking-wide text-violet-700 dark:text-emerald-300">
                    Featured
                  </p>
                  <p className="truncate font-semibold">{featured.title}</p>
                  <div className="mt-1 flex justify-center">
                    <RatingStars value={featured.average_rating} size="sm" />
                  </div>
                </div>
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* ===== Body ===== */}
      <div className="mx-auto max-w-6xl space-y-12 px-4 pb-24">
        {/* Featured-collection brochure (auto-rotating, renders nothing if none) */}
        <CollectionBrochure />

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-20 text-zinc-500 dark:text-zinc-400">
            <Spinner /> Loading the shelves…
          </div>
        ) : books.length === 0 ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-12 text-center shadow-sm dark:border-white/10 dark:bg-white/5">
            <p className="text-lg text-zinc-700 dark:text-zinc-300">The store is empty right now.</p>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              {user?.is_staff
                ? "Add your first book from the Django admin to fill these shelves."
                : "Check back soon — new books are on the way."}
            </p>
            <Link
              href="/books"
              className="mt-5 inline-block rounded-full bg-zinc-900 px-5 py-2.5 font-semibold text-white dark:bg-white dark:text-zinc-900"
            >
              Go to store
            </Link>
          </div>
        ) : (
          <>
            {shelves.continueBooks.length > 0 && (
              <BookShelf
                title="Continue reading"
                subtitle="Jump back in"
                books={shelves.continueBooks}
              />
            )}
            <BookShelf title="New arrivals" subtitle="Fresh on the shelves" books={shelves.newArrivals} />
            {shelves.topRated.length > 0 && (
              <BookShelf title="Top rated" subtitle="Loved by readers" books={shelves.topRated} />
            )}
            {shelves.audiobooks.length > 0 && (
              <BookShelf title="Audiobooks 🎧" subtitle="Listen anywhere" books={shelves.audiobooks} />
            )}
            {shelves.videos.length > 0 && (
              <BookShelf title="Video 🎬" subtitle="Watch in your browser" books={shelves.videos} />
            )}
            {shelves.ebooks.length > 0 && (
              <BookShelf title="Read online 📖" subtitle="In-browser PDF reader" books={shelves.ebooks} />
            )}
          </>
        )}

        {/* ===== News / What's new ===== */}
        <section>
          <h2 className="mb-3 text-xl font-bold text-zinc-900 dark:text-white">What&apos;s new</h2>
          <div className="flex gap-4 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {NEWS.map((n) => (
              <div
                key={n.title}
                className={`relative w-72 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br ${n.gradient} p-5 text-white shadow-lg`}
              >
                <div className="text-3xl">{n.icon}</div>
                <span className="mt-3 inline-block rounded-full bg-black/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                  {n.tag}
                </span>
                <h3 className="mt-2 text-lg font-bold leading-snug">{n.title}</h3>
                <p className="mt-1 text-sm text-white/90">{n.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ===== Feature strip ===== */}
        <section className="grid gap-4 sm:grid-cols-3">
          {[
            { icon: "🛒", title: "Buy once", text: "Instant access, saved to your library forever." },
            { icon: "📖", title: "Read online", text: "Bookmarks, highlights, themes, and zoom." },
            { icon: "🎧", title: "Listen", text: "Audiobook player that resumes to the second." },
          ].map((f) => (
            <div
              key={f.title}
              className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm transition-colors hover:bg-zinc-50 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10"
            >
              <div className="text-3xl">{f.icon}</div>
              <h3 className="mt-2 font-semibold text-zinc-900 dark:text-white">{f.title}</h3>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{f.text}</p>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
