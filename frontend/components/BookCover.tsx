/* eslint-disable @next/next/no-img-element */
// Plain <img>: covers are served from the Django origin (not Next's), so the
// next/image optimizer isn't applicable here.

export default function BookCover({
  src,
  title,
  className = "",
}: {
  src: string | null;
  title: string;
  className?: string;
}) {
  if (src) {
    return (
      <img
        src={src}
        alt={`Cover of ${title}`}
        className={`object-cover ${className}`}
      />
    );
  }
  // Fallback: a simple gradient placeholder with the title.
  return (
    <div
      className={`flex items-center justify-center bg-gradient-to-br from-zinc-700 to-zinc-900 p-3 text-center text-xs font-medium text-white ${className}`}
    >
      {title}
    </div>
  );
}
