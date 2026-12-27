"use client";

// Branded fallback for unexpected render/data errors anywhere below the root
// layout (the navbar and footer stay visible). Next passes `reset`, which
// re-renders the segment — enough for a transient API failure.

import { useEffect } from "react";
import Link from "next/link";
import Container from "@/components/Container";
import { GlowPage, surface } from "@/components/PageShell";
import { btnPrimary, btnSecondary, muted } from "@/components/ui";
import { reportClientError } from "@/lib/reportError";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Keep the details in the console for whoever is debugging; the page
    // itself only shows customer-friendly copy.
    console.error(error);
    reportClientError(error);
  }, [error]);

  return (
    <GlowPage>
      <Container className="py-20 text-center">
        <div className={`${surface} anim-fade-up mx-auto max-w-md px-6 py-10`}>
          <div
            aria-hidden="true"
            className="anim-pop mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-xl font-bold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
          >
            !
          </div>
          <p className="text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            Vaasi
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Something went wrong
          </h1>
          <p className={`mx-auto mt-3 max-w-md text-sm ${muted}`}>
            We couldn&apos;t load this page. Check your connection and try again —
            your library and reading progress are safe.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <button type="button" onClick={reset} className={btnPrimary}>
              Try again
            </button>
            <Link href="/" className={btnSecondary}>
              Go home
            </Link>
          </div>
        </div>
      </Container>
    </GlowPage>
  );
}
