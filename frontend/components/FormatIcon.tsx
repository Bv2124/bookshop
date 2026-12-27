// One icon set for the three formats (read / listen / watch), used by the book
// cards, the book page, the store filters and the player format switcher, so a
// format looks the same everywhere (no OS-dependent emoji).

import type { Medium } from "@/lib/resume";

/** 24×24 stroke paths, drawn with `fill="none" stroke="currentColor"`. */
export const FORMAT_ICON: Record<Medium, string> = {
  read: "M4 5a2 2 0 012-2h5v18H6a2 2 0 01-2-2zM13 3h5a2 2 0 012 2v14a2 2 0 01-2 2h-5z",
  listen: "M4 15v-3a8 8 0 0116 0v3M4 15a2 2 0 012-2h1v7H6a2 2 0 01-2-2zM20 15a2 2 0 00-2-2h-1v7h1a2 2 0 002-2z",
  watch: "M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM10 9l5 3-5 3z",
};

/** The store's format filter values mapped to a medium. */
export const FORMAT_MEDIUM = { pdf: "read", audio: "listen", video: "watch" } as const;

/** Short verbs for cards ("what can I do with it"). */
export const FORMAT_VERB: Record<Medium, string> = { read: "Read", listen: "Listen", watch: "Watch" };

/** Other small UI icons that used to be emoji. */
export const UI_ICON = {
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z",
  heart:
    "M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.6 4.5 7.1 4.5c2 0 3.6 1.1 4.9 2.9 1.3-1.8 2.9-2.9 4.9-2.9 3.5 0 5.7 3.5 4.4 6.8-1.8 4.6-9.3 9.2-9.3 9.2z",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4",
  quiz: "M9 9a3 3 0 115.2 2c-.9.8-2.2 1.4-2.2 3M12 17.5v.5M12 22a10 10 0 100-20 10 10 0 000 20z",
  infinity: "M7 15.5a3.5 3.5 0 110-7c3 0 7 7 10 7a3.5 3.5 0 100-7c-3 0-7 7-10 7z",
  users:
    "M16 20v-1.5a3.5 3.5 0 00-3.5-3.5h-5A3.5 3.5 0 004 18.5V20M10 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM20 20v-1.5a3.5 3.5 0 00-2.5-3.35M15.5 4.15a3.5 3.5 0 010 6.7",
  check: "M5 12.5l4.5 4.5L19 7.5",
  play: "M7 5l12 7-12 7z",
  speaker: "M4 9h3.5L12 5v14l-4.5-4H4zM16 9a4 4 0 010 6M18.5 6.5a7.5 7.5 0 010 11",
  mute: "M4 9h3.5L12 5v14l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5",
  x: "M6 6l12 12M18 6L6 18",
  link: "M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
} as const;

/** A stroke icon. Decorative by default (aria-hidden); pass `label` to make it speak. */
export function Icon({
  d,
  className = "h-4 w-4",
  label,
  filled = false,
}: {
  d: string;
  className?: string;
  label?: string;
  filled?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {label && <title>{label}</title>}
      <path d={d} />
    </svg>
  );
}

export function FormatIcon({
  medium,
  className,
  label,
}: {
  medium: Medium;
  className?: string;
  label?: string;
}) {
  return <Icon d={FORMAT_ICON[medium]} className={className} label={label} />;
}
