"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { askMicky, greeting, MICKY_NAME, STARTERS, type Audience, type MickyLink } from "@/lib/micky";

/**
 * Micky — the floating assistant on the dashboards. Everything runs in the browser
 * (lib/micky.ts is a small offline knowledge base), so it needs no API key and sends
 * nothing anywhere. The launcher sits bottom-right; Esc closes the panel.
 */

interface Message {
  id: number;
  from: "micky" | "me";
  text: string;
  links?: MickyLink[];
  suggestions?: string[];
}

// Brief "typing" pause so a reply doesn't feel like a page flash.
const THINK_MS = 450;

function Avatar({ size = 32 }: { size?: number }) {
  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className="grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-indigo-500 to-fuchsia-500 text-sm font-extrabold text-white shadow"
    >
      M
    </span>
  );
}

export default function MickyChat({ audience }: { audience: Audience }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [typing, setTyping] = useState(false);

  const nextId = useRef(1);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);

  const push = useCallback((m: Omit<Message, "id">) => {
    setMessages((prev) => [...prev, { ...m, id: nextId.current++ }]);
  }, []);

  // First time it opens: say hello (by then the signed-in user has loaded).
  useEffect(() => {
    if (open && messages.length === 0) {
      push({
        from: "micky",
        text: greeting(audience, user?.username),
        suggestions: STARTERS[audience],
      });
    }
  }, [open, messages.length, audience, user?.username, push]);

  // Keep the newest message in view.
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, typing, open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    launcherRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  function send(raw: string) {
    const text = raw.trim();
    if (!text || typing) return;
    push({ from: "me", text });
    setDraft("");
    setTyping(true);
    timer.current = setTimeout(() => {
      const r = askMicky(text, audience);
      push({ from: "micky", text: r.text, links: r.links, suggestions: r.suggestions });
      setTyping(false);
    }, THINK_MS);
  }

  function reset() {
    if (timer.current) clearTimeout(timer.current);
    setTyping(false);
    setMessages([]); // the greeting effect re-seeds it
  }

  // Only the latest Micky message offers follow-up chips, to keep the panel tidy.
  const lastMickyId = [...messages].reverse().find((m) => m.from === "micky")?.id;

  return (
    <>
      {open && (
        <section
          role="dialog"
          aria-label={`Chat with ${MICKY_NAME}`}
          className="fixed bottom-24 right-4 z-40 flex h-[34rem] max-h-[calc(100vh-7rem)] w-[23rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-700 dark:bg-zinc-900"
        >
          <header className="flex items-center gap-3 border-b border-zinc-200 bg-gradient-to-r from-indigo-600 to-fuchsia-600 px-4 py-3 text-white dark:border-zinc-700">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/20 text-base font-extrabold">M</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold leading-tight">{MICKY_NAME}</p>
              <p className="truncate text-xs text-white/80">Vaasi assistant</p>
            </div>
            <button
              type="button"
              onClick={reset}
              className="inline-flex min-h-11 items-center rounded-md px-2.5 text-xs font-medium text-white/90 hover:bg-white/15 sm:min-h-8"
              title="Start a new conversation"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={close}
              aria-label="Close chat"
              className="inline-flex h-11 w-11 items-center justify-center rounded-md text-xl leading-none text-white/90 hover:bg-white/15 sm:h-8 sm:w-8"
            >
              ×
            </button>
          </header>

          <div
            ref={logRef}
            role="log"
            aria-live="polite"
            aria-label="Conversation"
            className="flex-1 space-y-3 overflow-y-auto px-4 py-4"
          >
            {messages.map((m) => (
              <div key={m.id} className={m.from === "me" ? "flex justify-end" : "flex items-start gap-2"}>
                {m.from === "micky" && <Avatar size={28} />}
                <div className={`min-w-0 max-w-[85%] ${m.from === "me" ? "" : "flex-1"}`}>
                  <p
                    className={`whitespace-pre-line break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                      m.from === "me"
                        ? "rounded-br-sm bg-indigo-600 text-white"
                        : "rounded-bl-sm bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-100"
                    }`}
                  >
                    {m.text}
                  </p>

                  {m.links && m.links.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {m.links.map((l) => (
                        <Link
                          key={l.href}
                          href={l.href}
                          className="inline-flex min-h-9 items-center rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/40 dark:bg-indigo-500/10 dark:text-indigo-300 dark:hover:bg-indigo-500/20"
                        >
                          {l.label} →
                        </Link>
                      ))}
                    </div>
                  )}

                  {m.id === lastMickyId && !typing && m.suggestions && m.suggestions.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {m.suggestions.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => send(s)}
                          className="min-h-9 rounded-full border border-zinc-300 bg-white px-3 py-1 text-left text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {typing && (
              <div className="flex items-center gap-2" aria-label={`${MICKY_NAME} is typing`}>
                <Avatar size={28} />
                <span className="flex gap-1 rounded-2xl rounded-bl-sm bg-zinc-100 px-3.5 py-3 dark:bg-zinc-800">
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      style={{ animationDelay: `${i * 150}ms` }}
                      className="h-1.5 w-1.5 animate-pulse rounded-full bg-zinc-400 motion-reduce:animate-none"
                    />
                  ))}
                </span>
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(draft);
            }}
            className="flex items-center gap-2 border-t border-zinc-200 p-3 dark:border-zinc-700"
          >
            <label htmlFor="micky-input" className="sr-only">
              Ask {MICKY_NAME} a question
            </label>
            <input
              id="micky-input"
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={300}
              autoComplete="off"
              placeholder="Ask about Vaasi…"
              className="min-w-0 flex-1 rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100"
            />
            <button
              type="submit"
              disabled={!draft.trim() || typing}
              className="min-h-11 rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Send
            </button>
          </form>
        </section>
      )}

      <button
        ref={launcherRef}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-label={open ? "Close chat with Micky" : "Chat with Micky"}
        className="fixed bottom-5 right-4 z-40 flex items-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 to-fuchsia-600 py-2.5 pl-3 pr-4 text-sm font-bold text-white shadow-lg ring-1 ring-black/5 transition hover:scale-105 hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 motion-reduce:transition-none motion-reduce:hover:scale-100"
      >
        <span className="grid h-7 w-7 place-items-center rounded-full bg-white/25 text-sm font-extrabold">M</span>
        {open ? "Close" : "Ask Micky"}
      </button>
    </>
  );
}
