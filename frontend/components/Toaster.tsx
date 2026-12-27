"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { TOAST_EVENT, type ToastMessage } from "@/lib/toast";

/**
 * Renders toasts raised with `toast()` (lib/toast.ts): bottom-centre, one or two
 * at a time, announced politely to screen readers and never stealing focus.
 */
export default function Toaster() {
  const [items, setItems] = useState<ToastMessage[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const all = timers.current;
    function onToast(e: Event) {
      const msg = (e as CustomEvent<ToastMessage>).detail;
      if (!msg?.text) return;
      setItems((list) => [...list.slice(-1), msg]);
      all.set(
        msg.id,
        setTimeout(() => {
          setItems((list) => list.filter((m) => m.id !== msg.id));
          all.delete(msg.id);
        }, msg.duration)
      );
    }
    window.addEventListener(TOAST_EVENT, onToast);
    return () => {
      window.removeEventListener(TOAST_EVENT, onToast);
      all.forEach(clearTimeout);
      all.clear();
    };
  }, []);

  function dismiss(id: number) {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setItems((list) => list.filter((m) => m.id !== id));
  }

  return (
    <div
      aria-live="polite"
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-28 z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-24"
    >
      {items.map((m) => (
        <div
          key={m.id}
          className="anim-fade-up pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl bg-zinc-900 px-4 py-3 text-sm text-white shadow-2xl ring-1 ring-white/10 dark:bg-white dark:text-zinc-900"
        >
          <span className="min-w-0 flex-1">{m.text}</span>
          {m.action && (
            <Link
              href={m.action.href}
              onClick={() => dismiss(m.id)}
              className="shrink-0 rounded-full bg-white/15 px-3 py-1 font-semibold hover:bg-white/25 dark:bg-zinc-900/10 dark:hover:bg-zinc-900/20"
            >
              {m.action.label}
            </Link>
          )}
          <button
            type="button"
            onClick={() => dismiss(m.id)}
            aria-label="Dismiss"
            className="shrink-0 rounded-full px-1.5 text-white/70 hover:text-white dark:text-zinc-500 dark:hover:text-zinc-900"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
