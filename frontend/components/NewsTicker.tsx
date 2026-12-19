import { NEWS } from "@/lib/news";

/**
 * "Flash news" bar under the navbar: a fixed red label on the left and the latest
 * features running right-to-left in a loop, like a TV news crawl.
 *
 * The loop is seamless: the track holds two identical halves and animates by
 * -50% (see .marquee in globals.css). A half repeats NEWS twice so it is always
 * wider than the viewport. Everything past the first NEWS run is a visual
 * duplicate, hidden from assistive tech and the tab order.
 *
 * This bar is the exception (``marquee-always``): it crawls slowly at all times, with no
 * pause on hover/focus and no reduced-motion stop.
 */
export default function NewsTicker() {
  const half = [...NEWS, ...NEWS];
  return (
    <div
      role="region"
      aria-label="Flash news: what's new"
      className="flex items-stretch border-t border-red-700 bg-zinc-950 text-white"
    >
      {/* Fixed label — stays put while the headlines crawl past. */}
      <div
        className="relative z-10 flex shrink-0 items-center gap-2 bg-red-600 py-1 pl-4 pr-7 text-xs font-extrabold uppercase tracking-widest [clip-path:polygon(0_0,100%_0,calc(100%-14px)_100%,0_100%)]"
      >
        <span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-white motion-reduce:animate-none" />
        New <span className="hidden sm:inline">&nbsp;Updates</span>
      </div>

      <div className="marquee marquee-flat marquee-always min-w-0 flex-1">
        <div className="marquee-track flex w-max [--marquee-duration:120s]">
          {[0, 1].map((copy) => (
            <ul key={copy} aria-hidden={copy === 1 ? true : undefined} className={`flex shrink-0 items-center ${copy === 1 ? "marquee-dup" : ""}`}>
              {half.map((n, i) => {
                const duplicate = copy === 1 || i >= NEWS.length;
                return (
                  <li key={i} aria-hidden={duplicate || undefined} className={duplicate ? "marquee-dup" : undefined}>
                    <span className="flex h-8 items-center gap-2 whitespace-nowrap pl-6 text-xs font-medium">
                      <span aria-hidden>{n.icon}</span>
                      <span className="font-bold uppercase tracking-wide text-amber-400">{n.tag}:</span>
                      <span className="font-semibold">{n.title}</span>
                      <span className="hidden text-zinc-300 md:inline">— {n.text}</span>
                      <span aria-hidden className="ml-6 text-red-500">
                        ◆
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ))}
        </div>
      </div>
    </div>
  );
}
