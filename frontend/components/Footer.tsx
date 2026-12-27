"use client";

import Link from "next/link";

// A small sitemap people expect at the bottom of a store (Jakob's law), plus the
// policy pages Razorpay onboarding (and customers) expect to find.
const COLUMNS = [
  {
    title: "Shop",
    links: [
      { href: "/books", label: "Store" },
      { href: "/collections", label: "Collections" },
      { href: "/publishers", label: "Publishers" },
    ],
  },
  {
    title: "Your space",
    links: [
      { href: "/library", label: "Library" },
      { href: "/wishlist", label: "Wishlist" },
      { href: "/orders", label: "Orders" },
    ],
  },
  {
    title: "Help",
    links: [
      { href: "/contact", label: "Contact" },
      { href: "/refunds", label: "Refunds" },
      { href: "/terms", label: "Terms" },
      { href: "/privacy", label: "Privacy" },
      { href: "/publisher/apply", label: "Sell on Vaasi" },
    ],
  },
];

// Site footer. Client component so the copyright year is always the viewer's
// current year (never a stale build-time value). Follows the active theme.
export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-white/10 dark:bg-zinc-950 dark:text-zinc-400">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <Link href="/" className="inline-flex items-center gap-2" aria-label="Vaasi home">
            {/* Decorative: the wordmark next to it already says "vaasi". */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon_transparent.webp" alt="" width={435} height={200} loading="lazy" decoding="async" className="h-7 w-auto" />
            <span className="font-serif text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-100">vaasi</span>
          </Link>
          <p className="mt-2 max-w-xs text-sm">Buy once, then read, listen and watch on any device.</p>
        </div>

        {COLUMNS.map((col) => (
          <nav key={col.title} aria-label={col.title}>
            <p className="text-xs font-semibold uppercase tracking-widest text-zinc-900 dark:text-zinc-100">{col.title}</p>
            <ul className="mt-2 grid grid-cols-2 gap-x-4 sm:grid-cols-1">
              {col.links.map((link) => (
                <li key={link.href}>
                  {/* 44px rows on touch screens, tighter where a mouse is likely. */}
                  <Link
                    href={link.href}
                    className="flex min-h-11 items-center text-sm underline-offset-2 hover:text-zinc-900 hover:underline sm:min-h-8 dark:hover:text-white"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>

      <div className="mx-auto flex max-w-6xl flex-col items-center gap-1 border-t border-zinc-200 px-4 py-4 text-xs text-zinc-500 sm:flex-row sm:justify-between dark:border-white/10 dark:text-zinc-500">
        <p>© {year} Vaasi. All rights reserved.</p>
        <p>
          Built by{" "}
          <a
            href="https://bv2124.vercel.app/"
            target="_blank"
            rel="noopener noreferrer"
            className="underline-offset-2 hover:text-zinc-700 hover:underline dark:hover:text-zinc-300"
          >
            Bv2124
          </a>
        </p>
      </div>
    </footer>
  );
}
