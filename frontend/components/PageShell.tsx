// Shared shells for the stand-alone pages (sign-in flow, policies, error states) so
// they wear the same soft, frosted surface as the home page and dashboards: one
// rounded card that holds the heading, the content and its helper links together,
// over a faint colour glow that fades out instead of ending in a hard edge.
// Server-safe: no hooks here (Reveal is a client component and can be nested).

import Link from "next/link";
import Container from "@/components/Container";
import Reveal from "@/components/Reveal";
import { muted } from "@/components/ui";

/** The frosted card surface used by the home page tiles. */
export const surface =
  "rounded-2xl border border-zinc-200 bg-white/80 shadow-sm backdrop-blur dark:border-white/10 dark:bg-white/5";

/** Inline link style for prose and card footers. */
export const proseLink =
  "font-medium text-zinc-900 underline underline-offset-2 transition-colors hover:text-violet-700 dark:text-zinc-100 dark:hover:text-violet-300";

/** Soft colour glow behind a page's main card. Blurred and inset, so it has no edge. */
export function PageGlow() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-10 -z-10 flex justify-center">
      <div className="anim-blob h-64 w-[min(36rem,100%)] rounded-full bg-violet-300/25 blur-3xl dark:bg-violet-600/15" />
    </div>
  );
}

/** Page wrapper that keeps the glow behind the content without sideways scrolling. */
export function GlowPage({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`relative isolate overflow-x-clip ${className}`}>
      <PageGlow />
      {children}
    </div>
  );
}

/**
 * One card for an auth step: optional logo, the h1 and intro, the form, and the
 * helper links in a footer, all inside the same surface so nothing floats apart.
 */
export function AuthCard({
  title,
  intro,
  brand = false,
  footer,
  children,
}: {
  title: React.ReactNode;
  intro?: React.ReactNode;
  /** Show the Vaasi logo (links home) above the title. */
  brand?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <GlowPage>
      <Container>
        <div className={`${surface} anim-fade-up mx-auto max-w-sm`}>
          <div className="px-6 pt-7 text-center">
            {brand && (
              <Link href="/" className="anim-pop mb-5 flex flex-col items-center gap-3" aria-label="Vaasi home">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icon_transparent.webp" alt="Vaasi" width={435} height={200} className="h-12 w-auto" />
                <span className="font-serif text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
                  vaasi
                </span>
              </Link>
            )}
            <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">{title}</h1>
            {intro && <p className={`mt-2 text-sm ${muted}`}>{intro}</p>}
          </div>
          <div className="px-6 pb-6 pt-5">{children}</div>
          {footer && (
            <div className="border-t border-zinc-200/80 px-6 py-4 text-center text-sm text-zinc-500 dark:border-white/10 dark:text-zinc-400">
              {footer}
            </div>
          )}
        </div>
      </Container>
    </GlowPage>
  );
}

/** Policy / info page: title, intro and every section inside one card. */
export function InfoPage({
  title,
  intro,
  children,
}: {
  title: React.ReactNode;
  intro?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <GlowPage>
      <Container className="max-w-3xl">
        <article className={`${surface} anim-fade-up overflow-hidden`}>
          <header className="px-6 pb-5 pt-7 sm:px-8">
            <div aria-hidden="true" className="anim-bar mb-4 h-1 w-12 rounded-full bg-gradient-to-r from-violet-500 to-sky-400" />
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">{title}</h1>
            {intro && <p className={`mt-2 text-sm ${muted}`}>{intro}</p>}
          </header>
          <div className="divide-y divide-zinc-200/80 border-t border-zinc-200/80 text-sm leading-relaxed text-zinc-700 dark:divide-white/10 dark:border-white/10 dark:text-zinc-300">
            {children}
          </div>
        </article>
      </Container>
    </GlowPage>
  );
}

/** One section of an InfoPage: fades in as it scrolls into view. */
export function InfoSection({
  title,
  id,
  children,
}: {
  /** Rendered as the section's h2; omit for an untitled block. */
  title?: React.ReactNode;
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <Reveal>
      <section className="space-y-3 px-6 py-5 sm:px-8">
        {title && (
          <h2 id={id} className="scroll-mt-24 text-lg font-semibold text-zinc-900 dark:text-zinc-100">
            {title}
          </h2>
        )}
        {children}
      </section>
    </Reveal>
  );
}
