"use client";

import Link from "next/link";

// Policy pages Razorpay onboarding (and customers) expect to find.
const LEGAL_LINKS = [
  { href: "/publishers", label: "Publishers" },
  { href: "/publisher/apply", label: "Sell on Vaasi" },
  { href: "/contact", label: "Contact" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
  { href: "/refunds", label: "Refunds" },
];

// Site footer. Client component so the copyright year is always the viewer's
// current year (never a stale build-time value). Follows the active theme.
export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-white/10 dark:bg-zinc-950 dark:text-zinc-400">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-4 px-4 py-8 text-center sm:flex-row sm:justify-between sm:text-left">
        <div className="flex items-center gap-2">
          {/* Decorative: the wordmark next to it already says "vaasi". */}
          <img src="/icon_transparent.webp" alt="" width={435} height={200} loading="lazy" decoding="async" className="h-7 w-auto" />
          <span className="font-serif text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            vaasi
          </span>
        </div>

        <p className="text-xs">© {year} Vaasi. All rights reserved.</p>

        <p className="text-xs">
          Made with <span className="text-rose-500 dark:text-rose-400">♥</span> by{" "}
          <a
            href="https://bv2124.vercel.app/"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-zinc-800 underline decoration-zinc-400 underline-offset-2 transition-colors hover:text-zinc-950 dark:text-zinc-200 dark:decoration-zinc-600 dark:hover:text-white"
          >
            Bv2124
          </a>
        </p>
      </div>

      <nav
        aria-label="Legal"
        className="mx-auto flex max-w-6xl flex-wrap justify-center gap-x-5 gap-y-2 border-t border-zinc-200 px-4 py-4 text-xs sm:justify-start dark:border-white/10"
      >
        {LEGAL_LINKS.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="rounded hover:text-zinc-900 hover:underline underline-offset-2 dark:hover:text-white"
          >
            {link.label}
          </Link>
        ))}
      </nav>
    </footer>
  );
}
