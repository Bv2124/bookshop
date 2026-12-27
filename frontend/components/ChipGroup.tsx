"use client";

import { useState, type ReactNode } from "react";
import { muted } from "./ui";

/** Class for one pill toggle (filters, kind switches). 40px tall so it is easy to tap. */
export function chip(active: boolean): string {
  return `inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
    active
      ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
      : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
  }`;
}

type Option<T extends string> = { value: T | ""; label: ReactNode };

type SingleProps<T extends string> = {
  multiple?: false;
  value: T | "";
  onChange: (v: T | "") => void;
};

/** Multi-select: each chip toggles; the "" option (e.g. "Any") clears the selection
 *  and is the active one while nothing is selected. */
type MultiProps<T extends string> = {
  multiple: true;
  value: readonly T[];
  onChange: (v: T[]) => void;
};

/**
 * A labelled row of pill buttons (aria-pressed marks the active ones): single-choice
 * by default, or toggles with `multiple`.
 * With `max`, only the first `max` options are shown (plus the selected ones, wherever
 * they are) behind a "More" toggle, so a long list doesn't become a wall of chips.
 */
export default function ChipGroup<T extends string>(
  props: { label: string; options: Option<T>[]; max?: number } & (SingleProps<T> | MultiProps<T>)
) {
  const { label, options, max } = props;
  const [expanded, setExpanded] = useState(false);
  const isActive = (v: T | ""): boolean =>
    props.multiple ? (v === "" ? props.value.length === 0 : props.value.includes(v)) : props.value === v;
  const pick = (v: T | "") => {
    if (!props.multiple) return props.onChange(v);
    if (v === "") return props.onChange([]);
    props.onChange(props.value.includes(v) ? props.value.filter((x) => x !== v) : [...props.value, v]);
  };
  const collapsible = max !== undefined && options.length > max + 1;
  const shown =
    collapsible && !expanded
      ? options.filter((o, i) => i < max || isActive(o.value))
      : options;
  const hidden = options.length - shown.length;

  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      <span className={`mr-1 text-xs font-semibold uppercase tracking-wide ${muted}`} aria-hidden="true">
        {label}
      </span>
      {shown.map((o) => (
        <button
          key={o.value || "all"}
          type="button"
          aria-pressed={isActive(o.value)}
          className={chip(isActive(o.value))}
          onClick={() => pick(o.value)}
        >
          {o.label}
        </button>
      ))}
      {collapsible && (
        <button
          type="button"
          aria-expanded={expanded}
          className={`${chip(false)} border-dashed`}
          onClick={() => setExpanded((x) => !x)}
        >
          {expanded ? "Fewer" : `More (${hidden})`}
        </button>
      )}
    </div>
  );
}
