import type { BookLink, BookLinkKind } from "@/lib/types";
import { Badge, muted } from "./ui";

const KINDS: Record<BookLinkKind, { icon: string; label: string }> = {
  article: { icon: "📰", label: "Article" },
  video: { icon: "🎬", label: "Video" },
  course: { icon: "🎓", label: "Course" },
  book: { icon: "📚", label: "Book" },
  tool: { icon: "🛠️", label: "Tool" },
};

/** List of external further-learning links; each opens in a new tab. */
export default function FurtherLinks({ links }: { links: BookLink[] }) {
  if (links.length === 0) return null;
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
        Around the web
      </h3>
      <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
        {links.map((l) => {
          const kind = KINDS[l.kind] ?? { icon: "🔗", label: "Link" };
          return (
            <li key={l.id}>
              <a
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start gap-3 px-3 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
              >
                <span aria-hidden="true" className="text-xl leading-none">
                  {kind.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-zinc-900 underline-offset-2 dark:text-zinc-100">
                      {l.title}
                    </span>
                    <Badge>{kind.label}</Badge>
                  </span>
                  {l.description && (
                    <span className={`mt-0.5 block text-sm ${muted}`}>{l.description}</span>
                  )}
                  <span className="sr-only">(opens in a new tab)</span>
                </span>
                <span aria-hidden="true" className={muted}>
                  ↗
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
