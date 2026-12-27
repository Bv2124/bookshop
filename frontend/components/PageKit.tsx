"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { card } from "@/components/ui";

/** Every dashboard and page tile shares this shell so the page reads as one surface:
 *  same border, header, spacing and a staggered fade-up as it appears. */
export function DashCard({
  title,
  meta,
  index = 0,
  className = "",
  children,
  id,
}: {
  title: React.ReactNode;
  /** Small note on the right of the header (period, count, link...). */
  meta?: React.ReactNode;
  /** Position on the page: staggers the entrance animation. */
  index?: number;
  className?: string;
  children: React.ReactNode;
  id?: string;
}) {
  const headingId = id ? `${id}-heading` : undefined;
  return (
    <section
      aria-labelledby={headingId}
      style={{ animationDelay: `${index * 60}ms` }}
      className={`${card} anim-fade-up flex flex-col p-5 ${className}`}
    >
      <header className="mb-4 flex items-baseline justify-between gap-3">
        <h2 id={headingId} className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">
          {title}
        </h2>
        {meta && <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">{meta}</span>}
      </header>
      <div className="flex-1">{children}</div>
    </section>
  );
}

/** Horizontal bar that grows in from the left. `pct` is 0-100. */
export function Meter({
  pct,
  color = "bg-indigo-500",
  delay = 0,
  thin = false,
  label,
}: {
  pct: number;
  color?: string;
  delay?: number;
  thin?: boolean;
  /** When given, the bar is exposed as a progressbar; otherwise it is decorative. */
  label?: string;
}) {
  const a11y = label
    ? { role: "progressbar", "aria-label": label, "aria-valuenow": pct, "aria-valuemin": 0, "aria-valuemax": 100 }
    : { "aria-hidden": true };
  return (
    <div
      className={`${thin ? "h-1.5" : "h-2"} w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800`}
      {...a11y}
    >
      <div
        className={`anim-bar h-full rounded-full ${color}`}
        style={{ width: `${pct}%`, animationDelay: `${200 + delay}ms` }}
      />
    </div>
  );
}

/** Counts from 0 up to `target` over `ms` once mounted. Reduced-motion users get the value at once. */
export function useCountUp(target: number, ms = 300): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    const instant =
      !Number.isFinite(target) ||
      target === 0 ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = instant ? 1 : Math.min(1, (now - start) / ms);
      setValue(target * (1 - Math.pow(1 - t, 3)));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

/** Headline number tile: counts up on load; with `href` the whole tile is a link. */
export function StatCard({
  label,
  value,
  format = (n) => Math.round(n).toLocaleString("en-IN"),
  hint,
  accent,
  index,
  href,
}: {
  label: string;
  value: number;
  format?: (n: number) => string;
  hint?: string;
  accent: string;
  index: number;
  href?: string;
}) {
  const shown = useCountUp(value);
  const body = (
    <>
      <div className={`mb-3 h-1 w-10 rounded-full transition-all duration-300 group-hover:w-16 ${accent}`} />
      <p className="flex items-center justify-between gap-2 text-sm font-medium text-zinc-500 dark:text-zinc-400">
        {label}
        {href && (
          <span
            aria-hidden="true"
            className="text-zinc-400 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-zinc-700 dark:group-hover:text-zinc-200"
          >
            →
          </span>
        )}
      </p>
      <p className="mt-1 text-3xl font-bold tracking-tight text-zinc-900 tabular-nums dark:text-zinc-100">
        {format(shown)}
      </p>
      {hint && <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{hint}</p>}
    </>
  );
  // Only a linked tile lifts on hover; a static one must not look clickable.
  const cls = `${card} group anim-fade-up block h-full overflow-hidden p-5 transition duration-300 ${
    href ? "hover:-translate-y-0.5 hover:shadow-md" : ""
  }`;
  const style = { animationDelay: `${index * 50}ms` };
  return href ? (
    <Link
      href={href}
      style={style}
      className={`${cls} focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-zinc-100`}
    >
      {body}
    </Link>
  ) : (
    <div style={style} className={cls}>
      {body}
    </div>
  );
}

/** Page title row used across the app: h1, optional subtitle, optional actions on the right. Fades in. */
export function PageHeader({
  title,
  subtitle,
  actions,
  className = "",
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`anim-fade-up mb-6 flex flex-wrap items-center justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
