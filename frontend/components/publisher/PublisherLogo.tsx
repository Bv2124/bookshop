/* eslint-disable @next/next/no-img-element */

export default function PublisherLogo({ src, name, className = "" }: { src: string | null; name: string; className?: string }) {
  if (src) {
    return <img src={src} alt={`${name} logo`} className={`object-cover ${className}`} />;
  }
  return (
    <div
      role="img"
      aria-label={`${name} logo`}
      className={`flex items-center justify-center bg-zinc-200 font-serif font-bold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300 ${className}`}
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </div>
  );
}
