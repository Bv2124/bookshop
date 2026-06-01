"use client";

import { useEffect, useState } from "react";
import { input } from "./ui";

/**
 * Debounced search input. Calls onSearch ~350ms after the user stops typing
 * so we don't fire a request on every keystroke.
 */
export default function SearchBar({
  initial = "",
  placeholder = "Search…",
  onSearch,
}: {
  initial?: string;
  placeholder?: string;
  onSearch: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);

  useEffect(() => {
    const id = setTimeout(() => onSearch(value.trim()), 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div className="relative w-full sm:max-w-xs">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400">
        🔍
      </span>
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(e) => setValue(e.target.value)}
        className={`${input} pl-9`}
      />
    </div>
  );
}
