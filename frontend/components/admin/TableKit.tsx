"use client";

import { Spinner, input } from "@/components/ui";
import { IconSort } from "./icons";

// Shared table pieces for the admin console and the publisher studio, so every list
// page has the same row actions, filters, sorting and loading behaviour.

/** A real (small) button for a table row: 44px tall on touch screens, 32px from `sm`. */
export const rowBtn =
  "inline-flex min-h-11 items-center justify-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 sm:min-h-8";
/** The row's main forward action (e.g. "Send for review"). */
export const rowBtnPrimary =
  "inline-flex min-h-11 items-center justify-center gap-1 rounded-md bg-zinc-900 px-2.5 text-xs font-medium text-white transition-colors hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white sm:min-h-8";
/** Destructive row action, kept apart from the others by RowActions' divider. */
export const rowBtnDanger =
  "inline-flex min-h-11 items-center justify-center gap-1 rounded-md border border-red-200 bg-white px-2.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-900/60 dark:bg-zinc-900 dark:text-red-400 dark:hover:bg-red-950/40 sm:min-h-8";

/** Row actions: everyday actions first, then a divider, then the destructive one, so
 *  Delete is never a mis-tap away from Unpublish (Fitts, Proximity). */
export function RowActions({
  children,
  danger,
}: {
  children: React.ReactNode;
  danger?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {children}
      {danger && (
        <>
          <span aria-hidden="true" className="mx-1 h-6 w-px bg-zinc-200 dark:bg-zinc-700" />
          {danger}
        </>
      )}
    </div>
  );
}

export type SortState = { field: string; dir: "asc" | "desc" };

/** "-title" style ordering param for DRF's OrderingFilter. */
export function orderingParam(s: SortState): string {
  return s.dir === "desc" ? `-${s.field}` : s.field;
}

/** A clickable, announced column header (aria-sort on the <th>). */
export function SortHeader({
  label,
  field,
  sort,
  onSort,
  className = "",
  align = "left",
}: {
  label: string;
  field: string;
  sort: SortState;
  onSort: (s: SortState) => void;
  className?: string;
  align?: "left" | "right";
}) {
  const active = sort.field === field;
  const dir = active ? sort.dir : null;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
      className={`px-4 py-2 font-medium ${align === "right" ? "text-right" : ""} ${className}`}
    >
      <button
        type="button"
        onClick={() => onSort({ field, dir: active && sort.dir === "asc" ? "desc" : "asc" })}
        className={`-mx-1 inline-flex min-h-8 items-center gap-1 rounded px-1 uppercase tracking-wide transition-colors hover:text-zinc-900 dark:hover:text-zinc-100 ${
          active ? "text-zinc-900 dark:text-zinc-100" : ""
        }`}
      >
        {label}
        <IconSort dir={dir} />
        <span className="sr-only">
          {active ? `, sorted ${sort.dir === "asc" ? "ascending" : "descending"}` : ", sortable"}
        </span>
      </button>
    </th>
  );
}

/** One filter pattern everywhere: pill buttons with aria-pressed, optional counts. */
export function FilterPills<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value || "all"}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors sm:min-h-8 ${
              active
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            {o.label}
            {o.count !== undefined && o.count > 0 && (
              <span
                className={`rounded-full px-1.5 text-xs tabular-nums ${
                  active ? "bg-white/20" : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                }`}
              >
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Search box with a real accessible name (placeholder text is not a label). */
export function SearchInput({
  label,
  value,
  onChange,
  placeholder,
  className = "max-w-sm",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <input
      type="search"
      aria-label={label}
      className={`${input} ${className}`}
      placeholder={placeholder ?? `${label}…`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/**
 * Wraps a table so a page/search/sort change keeps the old rows on screen, dimmed,
 * with a small spinner, instead of swapping in a full-page loader (Doherty).
 * `initial` = nothing loaded yet: show skeleton rows.
 */
export function TableShell({
  loading,
  initial,
  empty,
  children,
}: {
  loading: boolean;
  initial: boolean;
  /** Rendered instead of the table when there are no rows. */
  empty?: React.ReactNode;
  children: React.ReactNode;
}) {
  if (initial) {
    return (
      <div aria-busy="true" className="space-y-2 p-4">
        <span className="sr-only" role="status">Loading…</span>
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="h-10 animate-pulse rounded-md bg-zinc-100 dark:bg-zinc-800" />
        ))}
      </div>
    );
  }
  return (
    <div aria-busy={loading} className="relative">
      {loading && (
        <div className="pointer-events-none absolute right-4 top-3 z-10 text-zinc-500 dark:text-zinc-400">
          <Spinner />
        </div>
      )}
      <div className={`transition-opacity duration-150 ${loading ? "opacity-50" : ""}`}>
        {empty ?? children}
      </div>
    </div>
  );
}

/** Footer row of a table card (holds Pagination inside the card: common region). */
export function CardFooter({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-t border-zinc-100 px-4 py-2 empty:hidden dark:border-zinc-800">
      {children}
    </div>
  );
}
