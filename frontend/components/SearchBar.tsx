"use client";

import { useEffect, useState } from "react";
import { Icon, UI_ICON } from "./FormatIcon";
import { input, muted } from "./ui";

/**
 * Debounced search input. Calls onSearch 300 ms after the user stops typing
 * so we don't fire a request on every keystroke. While the debounce is pending,
 * or while the parent says results are loading (`busy`), the magnifier turns into
 * a spinner so the user can see their search is being worked on.
 */
export default function SearchBar({
  initial = "",
  placeholder = "Search…",
  label,
  onSearch,
  busy = false,
}: {
  initial?: string;
  placeholder?: string;
  /** Accessible name; defaults to the placeholder. */
  label?: string;
  onSearch: (value: string) => void;
  /** The results for the current search are still loading. */
  busy?: boolean;
}) {
  const [value, setValue] = useState(initial);
  // Only report real changes: echoing ``initial`` back on mount would make a
  // page restored from the URL reset itself to page 1.
  const [sent, setSent] = useState(initial.trim());
  const pending = value.trim() !== sent;
  const searching = pending || busy;

  useEffect(() => {
    const id = setTimeout(() => {
      const next = value.trim();
      if (next === sent) return;
      setSent(next);
      onSearch(next);
    }, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, sent]);

  return (
    <div className="relative w-full sm:max-w-xs">
      <span
        className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${muted}`}
        aria-hidden="true"
      >
        {searching ? (
          <span className="block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : (
          <Icon d={UI_ICON.search} className="h-4 w-4" />
        )}
      </span>
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        aria-busy={searching}
        onChange={(e) => setValue(e.target.value)}
        className={`${input} min-h-11 pl-9 sm:min-h-9`}
      />
      <span className="sr-only" aria-live="polite">
        {searching && value.trim() ? "Searching…" : ""}
      </span>
    </div>
  );
}
