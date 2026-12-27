"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useBottomNoticeShowing } from "@/components/OfflineBanner";
import { useAudio } from "@/components/media/AudioProvider";
import { btnCta } from "@/components/ui";

const KEY = "vaasi_join_dismissed";
const SHOW_AFTER_PX = 700;

/**
 * A slim, dismissible invitation that slides up once a signed-out visitor has
 * scrolled past the first screens (i.e. has actually looked at books). Closing it
 * keeps it away for the rest of the browser session.
 *
 * It steps aside whenever something else owns the bottom edge: the offline /
 * server-waking notice, or the audiobook mini-player.
 */
export default function StickyJoinBar({ href }: { href: string }) {
  const [scrolled, setScrolled] = useState(false);
  const notice = useBottomNoticeShowing();
  const audio = useAudio();
  const miniPlayer = audio.bookId !== null && audio.hasPlayed;
  const visible = scrolled && !notice && !miniPlayer;

  useEffect(() => {
    function onScroll() {
      let dismissed = false;
      try {
        dismissed = sessionStorage.getItem(KEY) === "1";
      } catch {
        /* storage blocked: just show it */
      }
      setScrolled(!dismissed && window.scrollY > SHOW_AFTER_PX);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  function dismiss() {
    try {
      sessionStorage.setItem(KEY, "1");
    } catch {
      /* ignore */
    }
    setScrolled(false);
  }

  return (
    <div
      role="region"
      aria-label="Join Vaasi"
      inert={!visible}
      className={`fixed inset-x-3 bottom-3 z-40 mx-auto max-w-2xl transition duration-500 motion-reduce:transition-none ${
        visible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0"
      }`}
    >
      <div className="flex items-center gap-3 rounded-2xl bg-zinc-900 px-4 py-3 text-white shadow-2xl ring-1 ring-white/10 dark:bg-white dark:text-zinc-900">
        <span aria-hidden className="hidden text-2xl sm:inline">
          🎁
        </span>
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-semibold">Free books are waiting.</span>{" "}
          <span className="hidden text-white/75 sm:inline dark:text-zinc-600">One minute to sign up, then start reading.</span>
        </p>
        <Link
          href={href}
          className={`${btnCta} shrink-0`}
        >
          Create free account
        </Link>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss"
          className="flex size-11 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white dark:text-zinc-500 dark:hover:bg-zinc-900/10 dark:hover:text-zinc-900"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
