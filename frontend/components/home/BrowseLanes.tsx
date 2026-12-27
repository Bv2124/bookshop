import Link from "next/link";
import Reveal from "@/components/Reveal";

// "Shop by …" lanes, the way the big stores let you browse the aisles. Each tile is
// a store search that returns real titles in the current catalogue (the store page
// filters on ?q=), so none of them lands on an empty page.
const LANES = [
  { icon: "🧠", title: "Learn to learn", text: "Study smarter, remember more", q: "study", tint: "from-violet-600 to-indigo-700" },
  { icon: "🌱", title: "Build habits", text: "Small steps that stick", q: "habits", tint: "from-emerald-700 to-teal-800" },
  { icon: "💰", title: "Money basics", text: "Budgets, saving, interest", q: "money", tint: "from-orange-700 to-red-700" },
  { icon: "🌐", title: "How the web works", text: "DNS, HTTPS, packets", q: "internet", tint: "from-sky-700 to-blue-800" },
  { icon: "🐍", title: "Code in Python", text: "From zero in an afternoon", q: "python", tint: "from-green-700 to-emerald-800" },
  { icon: "🌙", title: "Bedtime stories", text: "Gentle reads for little ones", q: "story", tint: "from-fuchsia-700 to-purple-800" },
];

export default function BrowseLanes() {
  return (
    <section aria-labelledby="lanes-heading">
      <div className="mb-3 flex items-end justify-between">
        <div>
          <h2 id="lanes-heading" className="text-xl font-bold text-zinc-900 dark:text-white">
            Find your next read
          </h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Pick an aisle and start browsing</p>
        </div>
        <Link href="/books" className="inline-flex min-h-11 items-center text-sm font-semibold text-violet-700 underline-offset-4 hover:underline sm:min-h-9 dark:text-violet-300">
          All books →
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {LANES.map((l, i) => (
          <Reveal key={l.q} delay={i * 40}>
            <Link
              href={`/books?q=${encodeURIComponent(l.q)}`}
              className={`group relative flex h-full min-h-36 flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br ${l.tint} p-4 text-white shadow-md transition duration-300 hover:-translate-y-1 hover:shadow-xl motion-reduce:transition-none motion-reduce:hover:translate-y-0`}
            >
              <span
                aria-hidden
                className="text-3xl transition-transform duration-300 group-hover:scale-125 group-hover:-rotate-6 motion-reduce:transition-none"
              >
                {l.icon}
              </span>
              <span>
                <span className="block font-bold leading-snug">{l.title}</span>
                <span className="mt-0.5 block text-xs text-white">{l.text}</span>
              </span>
              <span
                aria-hidden
                className="absolute right-3 top-3 text-white/0 transition-all duration-300 group-hover:translate-x-0.5 group-hover:text-white/90"
              >
                →
              </span>
            </Link>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
