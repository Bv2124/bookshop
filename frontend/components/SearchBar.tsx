"use client";

import { useEffect, useRef, useState } from "react";
import { input, muted } from "./ui";

/**
 * Debounced search input. Calls onSearch ~350ms after the user stops typing
 * so we don't fire a request on every keystroke.
 */
export default function SearchBar({
  initial = "",
  placeholder = "Search…",
  label,
  onSearch,
}: {
  initial?: string;
  placeholder?: string;
  /** Accessible name; defaults to the placeholder. */
  label?: string;
  onSearch: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  // Only report real changes: echoing ``initial`` back on mount would make a
  // page restored from the URL reset itself to page 1.
  const lastSent = useRef(initial.trim());

  useEffect(() => {
    const id = setTimeout(() => {
      const next = value.trim();
      if (next === lastSent.current) return;
      lastSent.current = next;
      onSearch(next);
    }, 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div className="relative w-full sm:max-w-xs">
      <span
        className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${muted}`}
        aria-hidden="true"
      >
        🔍
      </span>
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        onChange={(e) => setValue(e.target.value)}
        className={`${input} pl-9`}
      />
    </div>
  );
}
