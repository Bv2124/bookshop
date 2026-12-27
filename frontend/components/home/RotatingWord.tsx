"use client";

import { useRef, useState } from "react";
import { useVisibleInterval } from "@/lib/useVisibleInterval";

const PHRASES = ["On every device.", "Read online.", "Listen anywhere.", "Watch anytime."];

/**
 * Cycles through short phrases in the hero headline. Screen readers get the
 * first phrase once (the animated copy is aria-hidden), and visitors who prefer
 * reduced motion keep that first phrase — no rotation at all.
 */
export default function RotatingWord() {
  const [i, setI] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);

  // Pauses with the tab, off-screen and for reduced-motion visitors.
  useVisibleInterval(() => setI((n) => (n + 1) % PHRASES.length), 2800, ref);

  return (
    <span ref={ref}>
      <span className="sr-only">{PHRASES[0]}</span>
      <span
        key={i}
        aria-hidden
        className="anim-fade-up inline-block bg-gradient-to-r from-violet-600 to-indigo-500 bg-clip-text text-transparent dark:from-violet-300 dark:to-indigo-300"
      >
        {PHRASES[i]}
      </span>
    </span>
  );
}
