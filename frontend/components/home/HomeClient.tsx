"use client";

import { useMemo } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { listBooks, paths } from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { useAuth } from "@/lib/auth";
import BookShelf from "@/components/BookShelf";
import { thumbOf } from "@/components/BookCover";
import { ShelfSkeleton } from "@/components/Skeletons";
import Reveal from "@/components/Reveal";
import RotatingWord from "@/components/home/RotatingWord";
import CoverWall from "@/components/home/CoverWall";
import TrustStrip from "@/components/home/TrustStrip";
import ContinueRow from "@/components/home/ContinueRow";
import GuestContinueRow, { useGuestContinue } from "@/components/home/GuestContinueRow";
import StartHereStrip from "@/components/home/StartHereStrip";
import BrowseLanes from "@/components/home/BrowseLanes";
import JoinBand from "@/components/home/JoinBand";
import StickyJoinBar from "@/components/home/StickyJoinBar";
import QuizNudge from "@/components/home/QuizNudge";
import PeekButton from "@/components/sample/PeekButton";
import { formatPrice } from "@/lib/format";
import { distributeShelves, isFree, isVideoOnly, SHELF_QUERIES, underPrice, uniqueBooks } from "@/lib/homeShelves";
import type { HomeShelves, ShelfName } from "@/lib/homeShelves";
import { MATCH_QUIZ_ID, openMatchQuiz } from "@/lib/bookMatch";
import { hasPreview } from "@/lib/previews";
import { Skeleton } from "@/components/ui";
import type { Book } from "@/lib/types";

// Below-the-fold, interaction-heavy blocks load as separate chunks so the first
// paint of the home page ships less JavaScript.
const FormatShowcase = dynamic(() => import("@/components/home/FormatShowcase"), {
  loading: () => <Skeleton className="mx-auto h-80 w-full max-w-md rounded-2xl" />,
});
const CollectionBrochure = dynamic(() => import("@/components/CollectionBrochure"), {
  loading: () => <Skeleton className="aspect-[16/10] w-full rounded-3xl sm:aspect-[21/9]" />,
});
const BookMatchQuiz = dynamic(() => import("@/components/home/BookMatchQuiz"), {
  loading: () => <Skeleton className="h-96 w-full rounded-3xl" />,
});

/** Live data once it arrives; until then the server-rendered public copy. */
function useShelf(name: ShelfName, initial: HomeShelves) {
  const opts = SHELF_QUERIES[name];
  const live = useApiData(paths.books(opts), () => listBooks(opts));
  const data = live.data ?? initial[name];
  return {
    data,
    loading: live.loading && !data,
    // Only when nothing at all could be loaded (no server copy, no cache).
    error: data ? null : live.error,
    reload: live.reload,
  };
}

export default function HomeClient({ initial }: { initial: HomeShelves }) {
  const { user, loading: authLoading } = useAuth();
  const newArrivals = useShelf("newArrivals", initial);
  const topRatedQ = useShelf("topRated", initial);
  const audio = useShelf("audiobooks", initial);
  const video = useShelf("videos", initial);
  const pdf = useShelf("ebooks", initial);

  const newBooks = newArrivals.data?.results ?? [];
  const shelvesLoading = newArrivals.loading;

  // The hero backdrop: the best-rated book (unrated ones sort last), else the newest.
  const featured = (topRatedQ.data?.results ?? []).find((b) => b.average_rating != null) ?? newBooks[0] ?? null;

  // Every distinct book we have loaded (newest first), and the slices the page sells
  // with: what is free, what is cheap, and which covers make up the hero wall.
  const allBooks = useMemo(
    () =>
      uniqueBooks(
        newArrivals.data?.results ?? [],
        topRatedQ.data?.results ?? [],
        audio.data?.results ?? [],
        video.data?.results ?? [],
        pdf.data?.results ?? []
      ),
    [newArrivals.data, topRatedQ.data, audio.data, video.data, pdf.data]
  );
  // Books a visitor can add at no cost (and, once signed in, has not already).
  const freeBooks = useMemo(() => allBooks.filter((b) => isFree(b) && !b.is_owned), [allBooks]);

  // What each row actually shows. With a small catalogue the raw queries overlap
  // heavily (every PDF is also a "new arrival"), so the books are shared out: the
  // narrow rows (free, video, audio) claim their titles first and the broad ones
  // take what is left, topping up with repeats only when a row would look empty.
  // Video-only titles stay on the video row, away from the reading/listening rows.
  const rows = useMemo(
    () =>
      distributeShelves(
        [
          { key: "free", books: freeBooks, noVideoOnly: true },
          { key: "newArrivals", books: newArrivals.data?.results ?? [], noVideoOnly: true },
          // -avg_rating still lists unrated books (null) at the end; drop them.
          {
            key: "topRated",
            books: (topRatedQ.data?.results ?? []).filter((b) => b.average_rating != null),
            noVideoOnly: true,
          },
          { key: "cheap", books: underPrice(allBooks, 10), noVideoOnly: true },
          { key: "audiobooks", books: audio.data?.results ?? [] },
          { key: "videos", books: video.data?.results ?? [] },
          { key: "ebooks", books: pdf.data?.results ?? [], noVideoOnly: true },
        ],
        ["free", "videos", "audiobooks", "topRated", "newArrivals", "cheap", "ebooks"]
      ),
    [freeBooks, allBooks, newArrivals.data, topRatedQ.data, audio.data, video.data, pdf.data]
  );
  const wallBooks = useMemo(() => allBooks.filter((b) => b.cover_image).slice(0, 6), [allBooks]);
  const totalBooks = newArrivals.data?.count ?? allBooks.length;
  // Signing up should land people in front of something to read, not on a blank dashboard.
  const startHref = freeBooks[0]
    ? `/register?next=${encodeURIComponent(`/books/${freeBooks[0].id}`)}`
    : "/register";
  const visitor = !authLoading && !user;
  const guestEntries = useGuestContinue();
  // A book we can show a few free pages of, preferring one that is free outright.
  const peekBook = useMemo(
    () => allBooks.find((b) => isFree(b) && b.has_sample) ?? allBooks.find((b) => b.has_sample),
    [allBooks],
  );

  // The format showcase uses whichever catalogue book comes in the most formats
  // (ties keep the newest), so its "available" line is as often true as possible.
  const showcaseBook = useMemo(() => {
    const byId = new Map<number, Book>();
    for (const q of [newArrivals.data, topRatedQ.data, audio.data, video.data, pdf.data]) {
      for (const b of q?.results ?? []) if (!byId.has(b.id)) byId.set(b.id, b);
    }
    const formats = (b: Book) => Number(b.has_pdf) + Number(b.has_audio) + Number(b.has_video);
    return [...byId.values()].sort((a, b) => formats(b) - formats(a))[0] ?? null;
  }, [newArrivals.data, topRatedQ.data, audio.data, video.data, pdf.data]);

  // Real titles for the live Read / Listen / Watch demo: one book that can be tried
  // in as many formats as possible, and for any format it lacks, the first title
  // that has it (null = that tab shows its animated mock-up instead).
  const liveBooks = useMemo(() => {
    const canRead = (b: Book) => Boolean(b.has_sample && b.has_pdf);
    const canHear = (b: Book) => hasPreview(b, "audio");
    const canWatch = (b: Book) => hasPreview(b, "video");
    const live = (b: Book) => Number(canRead(b)) + Number(canHear(b)) + Number(canWatch(b));
    const best = [...allBooks].sort((a, b) => live(b) - live(a))[0];
    const pick = (test: (b: Book) => boolean) => (best && test(best) ? best : (allBooks.find(test) ?? null));
    return { read: pick(canRead), listen: pick(canHear), watch: pick(canWatch) };
  }, [allBooks]);

  // Live counts per format for the hero (the queries report the catalogue total).
  const formatCounts = {
    read: pdf.data?.count ?? 0,
    listen: audio.data?.count ?? 0,
    watch: video.data?.count ?? 0,
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-violet-50 via-white to-zinc-50 text-zinc-900 dark:from-[#1c1430] dark:via-zinc-950 dark:to-black dark:text-white">
      {/* ===== Hero ===== */}
      <section className="relative overflow-hidden">
        {/* Backdrop: blurred cover, tint and colour blobs. Masked so it fades into the
            page background instead of ending in a hard edge above the body. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 [-webkit-mask-image:linear-gradient(to_bottom,#000_65%,transparent)] [mask-image:linear-gradient(to_bottom,#000_65%,transparent)]"
        >
          {featured?.cover_image && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={thumbOf(featured)!}
              alt=""
              aria-hidden
              decoding="async"
              width={300}
              height={400}
              className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-15 blur-2xl dark:opacity-20"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-white via-white/60 to-transparent dark:from-zinc-950 dark:via-zinc-950/60 dark:to-transparent" />
          {/* Slow-drifting colour blobs behind the headline */}
          <div aria-hidden className="pointer-events-none absolute inset-0">
            <div className="anim-blob absolute -left-24 top-10 h-72 w-72 rounded-full bg-violet-400/25 blur-3xl dark:bg-violet-600/25" />
            <div className="anim-blob absolute -right-20 bottom-0 h-80 w-80 rounded-full bg-sky-300/25 blur-3xl [animation-delay:-7s] dark:bg-emerald-500/15" />
          </div>
        </div>

        <div className="relative mx-auto max-w-6xl px-4 py-10 sm:py-14">
          <div className="grid items-center gap-10 sm:grid-cols-[1fr_auto]">
            <div>
              <span className="inline-flex items-center rounded-full bg-violet-600/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-violet-700 ring-1 ring-violet-600/20 dark:bg-white/10 dark:text-emerald-300 dark:ring-white/15">
                ✨ One book · read, listen or watch
              </span>
              <h1 className="mt-4 text-4xl font-extrabold leading-tight sm:text-6xl">
                Your books.
                <br />
                {/* The gradient lives on RotatingWord's own span: bg-clip-text does not
                    reach through an animated inline-block child. */}
                <RotatingWord />
              </h1>
              <p className="mt-4 max-w-lg text-lg leading-relaxed text-zinc-700 dark:text-zinc-300">
                Read a chapter on your laptop, <strong className="font-semibold text-zinc-900 dark:text-white">listen</strong> to
                the next in the car, <strong className="font-semibold text-zinc-900 dark:text-white">watch</strong> the
                video edition on your phone. Buy once, switch formats any time, and your place follows you.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                {!user && peekBook && (
                  <PeekButton
                    book={peekBook}
                    className="rounded-full bg-zinc-900 px-6 py-3 font-semibold text-white transition-transform hover:scale-105 dark:bg-white dark:text-zinc-900"
                  >
                    👀 Peek inside — no sign-up
                  </PeekButton>
                )}
                {/* Secondary CTA: the 30-second quiz, further down the page */}
                <a
                  href={`#${MATCH_QUIZ_ID}`}
                  onClick={(e) => {
                    e.preventDefault();
                    openMatchQuiz();
                  }}
                  className="group relative inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-600 px-6 py-3 font-semibold text-white shadow-lg shadow-violet-600/25 transition-transform hover:scale-105 motion-reduce:hover:scale-100"
                >
                  <span aria-hidden>🎯</span> Take the 30-Sec Book Match Quiz
                </a>
                {!user && (
                  <Link
                    href={startHref}
                    className="px-3 py-3 font-semibold text-zinc-800 underline-offset-4 hover:underline dark:text-white"
                  >
                    {freeBooks.length > 0 ? "Start reading free" : "Create free account"}
                  </Link>
                )}
                <Link
                  href="/books"
                  className={
                    user
                      ? "rounded-full bg-zinc-900 px-6 py-3 font-semibold text-white transition-transform hover:scale-105 dark:bg-white dark:text-zinc-900"
                      : "px-3 py-3 font-semibold text-zinc-700 underline-offset-4 hover:underline dark:text-zinc-300"
                  }
                >
                  {user ? "Browse the store" : "Browse the store →"}
                </Link>
                {user && (
                  <Link
                    href="/library"
                    className="rounded-full border border-zinc-300 px-6 py-3 font-semibold text-zinc-800 hover:bg-zinc-900/5 dark:border-white/30 dark:text-white dark:hover:bg-white/10"
                  >
                    My Library
                  </Link>
                )}
              </div>

              {/* Live facts about the shelf, so the first screen says what is actually here */}
              {totalBooks > 0 && (
                <ul className="mt-6 flex flex-wrap gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  <li className="rounded-full bg-white/70 px-3 py-1 ring-1 ring-zinc-900/10 dark:bg-white/10 dark:ring-white/15">
                    📚 {totalBooks} {totalBooks === 1 ? "book" : "books"}
                  </li>
                  {freeBooks.length > 0 && (
                    <li className="rounded-full bg-amber-400/20 px-3 py-1 ring-1 ring-amber-500/30">
                      🎁 {freeBooks.length} free to start
                    </li>
                  )}
                  {formatCounts.read > 0 && (
                    <li className="rounded-full bg-white/70 px-3 py-1 ring-1 ring-zinc-900/10 dark:bg-white/10 dark:ring-white/15">
                      📖 {formatCounts.read} to read
                    </li>
                  )}
                  {formatCounts.listen > 0 && (
                    <li className="rounded-full bg-white/70 px-3 py-1 ring-1 ring-zinc-900/10 dark:bg-white/10 dark:ring-white/15">
                      🎧 {formatCounts.listen} to hear
                    </li>
                  )}
                  {formatCounts.watch > 0 && (
                    <li className="rounded-full bg-white/70 px-3 py-1 ring-1 ring-zinc-900/10 dark:bg-white/10 dark:ring-white/15">
                      🎬 {formatCounts.watch} to watch
                    </li>
                  )}
                </ul>
              )}
            </div>

            {/* Real covers, floating — books on screen before the first scroll */}
            <CoverWall books={wallBooks} />
          </div>
        </div>
      </section>

      {/* ===== Body ===== */}
      <div className="mx-auto max-w-6xl space-y-12 px-4 pb-24">
        {/* One group straight under the hero, so the two read as a pair */}
        <div className="space-y-4">
          {/* "Continue" only when there is something to continue: a member's real
              progress (ContinueRow renders nothing otherwise), or what a guest saved or
              previewed in this browser. Brand-new visitors get instant previews instead. */}
          {user ? (
            <ContinueRow />
          ) : visitor && guestEntries.length > 0 ? (
            <GuestContinueRow entries={guestEntries} signupHref={startHref} />
          ) : visitor ? (
            <StartHereStrip books={allBooks} signupHref={startHref} />
          ) : null}

          {/* Reassurance for first-time visitors */}
          <TrustStrip hasFree={freeBooks.length > 0} />
        </div>

        {/* The "aha": one real book, tried as text, audio and video with no account */}
        <Reveal>
          <FormatShowcase book={showcaseBook} live={liveBooks} signupHref={visitor ? startHref : undefined} />
        </Reveal>

        {shelvesLoading ? (
          <>
            <ShelfSkeleton />
            <ShelfSkeleton />
          </>
        ) : newArrivals.error ? (
          // The server never answered (still asleep, or down). That is not "empty".
          <div className="rounded-2xl border border-zinc-200 bg-white p-12 text-center shadow-sm dark:border-white/10 dark:bg-white/5">
            <p className="text-lg text-zinc-700 dark:text-zinc-300">We couldn&apos;t load the books just now.</p>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              The server may still be starting up. Give it a moment and try again.
            </p>
            <button
              type="button"
              onClick={() => {
                newArrivals.reload();
                topRatedQ.reload();
                audio.reload();
                video.reload();
                pdf.reload();
              }}
              className="mt-5 inline-block rounded-full bg-zinc-900 px-5 py-2.5 font-semibold text-white dark:bg-white dark:text-zinc-900"
            >
              Try again
            </button>
          </div>
        ) : newBooks.length === 0 ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-12 text-center shadow-sm dark:border-white/10 dark:bg-white/5">
            <p className="text-lg text-zinc-700 dark:text-zinc-300">The store is empty right now.</p>
            {user?.is_staff ? (
              <>
                <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                  Add a book and it will show up on these shelves.
                </p>
                <Link
                  href="/admin/books/new"
                  className="mt-5 inline-block rounded-full bg-zinc-900 px-5 py-2.5 font-semibold text-white dark:bg-white dark:text-zinc-900"
                >
                  Add your first book in the admin console
                </Link>
              </>
            ) : (
              <>
                <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                  Check back soon — new books are on the way.
                </p>
                <Link
                  href="/books"
                  className="mt-5 inline-block rounded-full bg-zinc-900 px-5 py-2.5 font-semibold text-white dark:bg-white dark:text-zinc-900"
                >
                  Go to store
                </Link>
              </>
            )}
          </div>
        ) : (
          <>
            {/* Order = what a first-time visitor should meet: something free to read, then
                what is new, a banner, the invitation to join, and only then the long tail.
                Returning readers get "Continue reading" first. Each shelf fades up as it
                scrolls into view, and a shelf that merely repeats another is skipped. */}
            {rows.free.length > 0 && (
              <div id="free" className="scroll-mt-28">
                <Reveal>
                  <BookShelf
                    title="Start reading free 🎁"
                    subtitle="No payment needed — just a free account"
                    books={rows.free}
                  />
                </Reveal>
              </div>
            )}
            {rows.newArrivals.length > 0 && (
              <Reveal>
                <BookShelf title="New arrivals" subtitle="Fresh on the shelves" books={rows.newArrivals} />
              </Reveal>
            )}

            {/* Featured-collection brochure (auto-rotating, renders nothing if none) */}
            <CollectionBrochure />

            {visitor && (
              <Reveal>
                <JoinBand startHref={startHref} freeCount={freeBooks.length} />
              </Reveal>
            )}

            {/* Mid-page: the 30-second book match (the hero button scrolls here) */}
            <Reveal>
              <BookMatchQuiz books={allBooks} />
            </Reveal>

            {rows.topRated.length > 0 && (
              <Reveal>
                <BookShelf title="Top rated" subtitle="Loved by readers" books={rows.topRated} />
              </Reveal>
            )}
            {rows.audiobooks.length > 0 && (
              <Reveal>
                <BookShelf title="Audiobooks 🎧" subtitle="Listen anywhere" books={rows.audiobooks} />
              </Reveal>
            )}
            {rows.videos.length > 0 && (
              <Reveal>
                <BookShelf
                  title="Video 🎬"
                  subtitle={
                    rows.videos.some(isVideoOnly) ? "Films, shorts and video editions" : "Watch in your browser"
                  }
                  books={rows.videos}
                />
              </Reveal>
            )}
            {rows.cheap.length >= 3 && (
              <Reveal>
                <BookShelf
                  title={`Quick reads under ${formatPrice(10)}`}
                  subtitle="Small price, big ideas"
                  books={rows.cheap}
                />
              </Reveal>
            )}
            {rows.ebooks.length > 0 && (
              <Reveal>
                <BookShelf title="Read online 📖" subtitle="In-browser PDF reader" books={rows.ebooks} />
              </Reveal>
            )}
          </>
        )}

        {/* No shelves (server asleep or store empty): the quiz still works from cache. */}
        {!shelvesLoading && (newArrivals.error || newBooks.length === 0) && <BookMatchQuiz books={allBooks} />}

        {/* Browse the aisles */}
        <BrowseLanes />


        {/* End-of-page nudge back up to the quiz */}
        {!shelvesLoading && !newArrivals.error && newBooks.length > 0 && (
          <Reveal>
            <QuizNudge />
          </Reveal>
        )}
      </div>

      {visitor && freeBooks.length > 0 && <StickyJoinBar href={startHref} />}
    </div>
  );
}
