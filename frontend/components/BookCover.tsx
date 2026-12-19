/* eslint-disable @next/next/no-img-element */
// Plain <img>: covers are served from the Django origin (not Next's), so the
// next/image optimizer isn't applicable here.

/** The small cover for cards, shelves and lists (falls back to the full image). */
export function thumbOf(b: { cover_thumb?: string | null; cover_image: string | null }): string | null {
  return b.cover_thumb ?? b.cover_image;
}

export default function BookCover({
  src,
  title,
  className = "",
  priority = false,
}: {
  src: string | null;
  title: string;
  className?: string;
  /** Above-the-fold cover: load eagerly at high priority. Everything else is lazy. */
  priority?: boolean;
}) {
  if (src) {
    return (
      <img
        src={src}
        alt={`Cover of ${title}`}
        // Covers are 3:4; the width/height pair reserves that box before the image
        // arrives (className's aspect-ratio / explicit size still wins visually).
        width={300}
        height={400}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        fetchPriority={priority ? "high" : "auto"}
        className={`object-cover ${className}`}
      />
    );
  }
  // Fallback: a simple gradient placeholder with the title. role="img" +
  // aria-label so screen readers announce it like a real cover.
  return (
    <div
      role="img"
      aria-label={`Cover of ${title}`}
      className={`flex items-center justify-center bg-gradient-to-br from-zinc-700 to-zinc-900 p-3 text-center text-xs font-medium text-white ${className}`}
    >
      {title}
    </div>
  );
}
