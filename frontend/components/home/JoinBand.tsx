import Link from "next/link";

const PERKS = [
  { icon: "📖", title: "Start free", text: "Verify your email, add a free book in one tap, and start reading." },
  { icon: "🔖", title: "Never lose your place", text: "Pages, timestamps and highlights follow you across devices." },
  { icon: "🎓", title: "Learn as you go", text: "Learning books come with graded quizzes of their own." },
];

/**
 * The in-page invitation for signed-out visitors, placed after they have seen
 * real books. `startHref` points at the account screen and brings them back to a
 * free book afterwards, so signing up lands them in front of something to read.
 */
export default function JoinBand({ startHref, freeCount }: { startHref: string; freeCount: number }) {
  return (
    <section
      aria-labelledby="join-heading"
      className="relative overflow-hidden rounded-3xl bg-zinc-900 p-6 text-white shadow-xl sm:p-10 dark:bg-white/10 dark:ring-1 dark:ring-white/10"
    >
      <div aria-hidden className="anim-blob pointer-events-none absolute -right-10 -top-16 h-60 w-60 rounded-full bg-violet-500/30 blur-3xl" />
      <div aria-hidden className="anim-blob pointer-events-none absolute -bottom-16 left-10 h-52 w-52 rounded-full bg-emerald-400/20 blur-3xl [animation-delay:-5s]" />

      <div className="relative grid gap-8 lg:grid-cols-[1fr_1.4fr] lg:items-center">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-300">Free to join</p>
          <h2 id="join-heading" className="mt-2 text-3xl font-extrabold leading-tight">
            {freeCount > 0 ? `${freeCount} free ${freeCount === 1 ? "book is" : "books are"} waiting for you` : "Your library is waiting"}
          </h2>
          <p className="mt-2 text-white/80">Create an account in a minute and keep everything in one place.</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              href={startHref}
              className="rounded-full bg-white px-6 py-3 font-semibold text-zinc-900 transition-transform hover:scale-105"
            >
              Create free account
            </Link>
            <Link
              href="/login"
              className="rounded-full border border-white/30 px-6 py-3 font-semibold text-white hover:bg-white/10"
            >
              Log in
            </Link>
          </div>
        </div>

        <ul className="grid gap-4 sm:grid-cols-3">
          {PERKS.map((p) => (
            <li key={p.title} className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/15">
              <span aria-hidden className="text-2xl">
                {p.icon}
              </span>
              <p className="mt-2 font-semibold">{p.title}</p>
              <p className="mt-1 text-sm text-white">{p.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
