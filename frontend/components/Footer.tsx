"use client";

// Site footer. Client component so the copyright year is always the viewer's
// current year (never a stale build-time value).
export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-white/10 bg-zinc-950 text-zinc-400">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-4 px-4 py-8 text-center sm:flex-row sm:justify-between sm:text-left">
        <div className="flex items-center gap-2">
          <img src="/icon_transparent.png" alt="Vaasi" className="h-7 w-auto" />
          <span className="font-serif text-lg font-bold tracking-tight text-zinc-100">
            vaasi
          </span>
        </div>

        <p className="text-xs text-zinc-500">
          © {year} Vaasi. All rights reserved.
        </p>

        <p className="text-xs text-zinc-500">
          Made with <span className="text-rose-400">♥</span> by{" "}
          <a
            href="https://bv2124.vercel.app/"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-zinc-200 underline decoration-zinc-600 underline-offset-2 transition-colors hover:text-white"
          >
            Bv2124
          </a>
        </p>
      </div>
    </footer>
  );
}
