// Branded 404 for unknown URLs (and any notFound() call).

import Link from "next/link";
import Container from "@/components/Container";
import { btnPrimary, btnSecondary, muted } from "@/components/ui";

export default function NotFound() {
  return (
    <Container className="py-20 text-center">
      <p className="text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        404
      </p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
        Page not found
      </h1>
      <p className={`mx-auto mt-3 max-w-md text-sm ${muted}`}>
        The page you&apos;re looking for doesn&apos;t exist or has moved.
      </p>
      <div className="mt-6 flex justify-center gap-3">
        <Link href="/books" className={btnPrimary}>
          Browse books
        </Link>
        <Link href="/" className={btnSecondary}>
          Go home
        </Link>
      </div>
    </Container>
  );
}
