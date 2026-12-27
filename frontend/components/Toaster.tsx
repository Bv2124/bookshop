"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { TOAST_EVENT, type ToastMessage } from "@/lib/toast";

const TONE_ICON: Record<ToastMessage["tone"], string | null> = {
  default: null,
  success: "✓",
  error: "!",
};

/**
 * Renders toasts raised with `toast()` (lib/toast.ts): bottom-centre, one or two
 * at a time, announced politely to screen readers and never stealing focus.
 * Hovering or focusing a toast pauses its timer so actions like "Undo" stay usable.
 */
export default function Toaster() {
  const [items, setItems] = useState<ToastMessage[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  function schedule(msg: ToastMessage) {
    clearTimeout(timers.current.get(msg.id));
    timers.current.set(
      msg.id,
      setTimeout(() => {
        setItems((list) => list.filter((m) => m.id !== msg.id));
        timers.current.delete(msg.id);
      }, msg.duration)
    );
  }

  useEffect(() => {
    const all = timers.current;
    function onToast(e: Event) {
      const msg = (e as CustomEvent<ToastMessage>).detail;
      if (!msg?.text) return;
      setItems((list) => [...list.slice(-1), msg]);
      schedule(msg);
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

  function pause(id: number) {
    clearTimeout(timers.current.get(id));
  }

  const actionCls =
    "shrink-0 inline-flex min-h-9 items-center rounded-full bg-white/15 px-3 font-semibold hover:bg-white/25 dark:bg-zinc-900/10 dark:hover:bg-zinc-900/20";

  return (
    <div
      aria-live="polite"
      role="status"
      // Sits above the bottom notice stack (wake/offline notices, sticky join bar).
      className="pointer-events-none fixed inset-x-0 bottom-28 z-[95] flex flex-col items-center gap-2 px-4 sm:bottom-24"
    >
      {items.map((m) => (
        <div
          key={m.id}
          onMouseEnter={() => pause(m.id)}
          onMouseLeave={() => schedule(m)}
          onFocus={() => pause(m.id)}
          onBlur={() => schedule(m)}
          className="anim-fade-up pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl bg-zinc-900 py-2 pl-4 pr-2 text-sm text-white shadow-2xl ring-1 ring-white/10 dark:bg-white dark:text-zinc-900"
        >
          {TONE_ICON[m.tone] && (
            <span
              aria-hidden="true"
              className={`grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold ${
                m.tone === "error" ? "bg-red-500 text-white" : "bg-emerald-500 text-white"
              }`}
            >
              {TONE_ICON[m.tone]}
            </span>
          )}
          <span className="min-w-0 flex-1 py-1">{m.text}</span>
          {m.action?.href !== undefined && m.action.href && (
            <Link href={m.action.href} onClick={() => dismiss(m.id)} className={actionCls}>
              {m.action.label}
            </Link>
          )}
          {m.action?.onClick && (
            <button
              type="button"
              onClick={() => {
                m.action?.onClick?.();
                dismiss(m.id);
              }}
              className={actionCls}
            >
              {m.action.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => dismiss(m.id)}
            aria-label="Dismiss"
            className="grid size-10 shrink-0 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white dark:text-zinc-500 dark:hover:bg-zinc-900/5 dark:hover:text-zinc-900"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
