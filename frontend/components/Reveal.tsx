"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Fades and slides its children in the first time they scroll into view.
 * `delay` (ms) staggers siblings. Reduced-motion users see the content at once.
 *
 * Content is visible by default (server HTML, no-JS, and anything already on
 * screen when the page loads): it is only hidden once the observer's first report
 * says it is below the fold, and it comes back quickly (~250 ms) as soon as any of
 * it enters the viewport.
 */
export default function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // "shown" = visible, no motion; "waiting" = hidden below the fold; "in" = animating in.
  const [phase, setPhase] = useState<"shown" | "waiting" | "in">("shown");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let first = true;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          // Already on screen at load: leave it alone. Otherwise play the fade.
          if (!first) setPhase("in");
          io.disconnect();
        } else if (first) {
          setPhase("waiting");
        }
        first = false;
      },
      { threshold: 0 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const motion =
    phase === "shown"
      ? ""
      : phase === "waiting"
        ? "translate-y-3 opacity-0"
        : "translate-y-0 opacity-100 transition duration-[250ms] ease-out";

  return (
    <div
      ref={ref}
      style={{ transitionDelay: phase === "in" ? `${delay}ms` : "0ms" }}
      className={`motion-reduce:translate-y-0 motion-reduce:opacity-100 motion-reduce:transition-none ${motion} ${className}`}
    >
      {children}
    </div>
  );
}
