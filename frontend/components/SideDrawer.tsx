"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";

export type DrawerIconName =
  | "home"
  | "store"
  | "collections"
  | "publishers"
  | "formats"
  | "quiz"
  | "library"
  | "wishlist"
  | "offline"
  | "orders"
  | "account"
  | "admin"
  | "sell";
export type DrawerLink = { href: string; label: string; icon?: DrawerIconName };
export type DrawerSection = { title: string; links: DrawerLink[] };

/**
 * Slide-in navigation panel, opened from the navbar's menu button.
 *
 * Presentational: Navbar owns the open state and decides which destinations to
 * show (they depend on who is signed in). Rendered as a *sibling* of the sticky
 * header, not inside it, because the header's backdrop-blur would otherwise turn
 * it into the containing block for `fixed` and pin the drawer to the header.
 *
 * While open it locks page scroll, closes on Escape / backdrop click / any link,
 * and hands focus back to the button that opened it.
 */
export default function SideDrawer({
  open,
  onClose,
  dark,
  sections,
  isActive,
  user,
  authLoading,
  onLogout,
  footer,
  returnFocusRef,
}: {
  open: boolean;
  onClose: () => void;
  dark: boolean;
  sections: DrawerSection[];
  isActive: (href: string) => boolean;
  user: { username: string; email?: string | null } | null;
  authLoading: boolean;
  onLogout: () => void;
  /** Extra controls pinned to the bottom (the theme switcher). */
  footer?: React.ReactNode;
  /** Gets focus back when the drawer closes. */
  returnFocusRef: React.RefObject<HTMLElement | null>;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // Focus in on open, back to the opener on close.
  useEffect(() => {
    if (open) {
      closeRef.current?.focus();
    } else if (wasOpen.current) {
      returnFocusRef.current?.focus();
    }
    wasOpen.current = open;
  }, [open, returnFocusRef]);

  // Don't let the page scroll behind the panel.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const muted = dark ? "text-zinc-300 hover:text-white" : "text-zinc-600 hover:text-zinc-900";
  const hoverBg = dark ? "hover:bg-white/10" : "hover:bg-zinc-900/5";
  const divider = dark ? "border-white/10" : "border-zinc-200";
  const sub = dark ? "text-zinc-400" : "text-zinc-500";
  const itemCls = (active: boolean) =>
    `flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      active ? (dark ? "bg-white text-zinc-900" : "bg-zinc-900 text-white") : `${muted} ${hoverBg}`
    }`;

  return (
    <>
      {/* Backdrop */}
      <div
        aria-hidden
        onClick={onClose}
        className={`fixed inset-0 z-[60] bg-black/50 backdrop-blur-[2px] transition-opacity duration-300 motion-reduce:transition-none ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />

      <aside
        id="side-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Site menu"
        inert={!open}
        className={`fixed inset-y-0 left-0 z-[61] flex w-72 max-w-[85vw] flex-col border-r shadow-2xl transition-transform duration-300 ease-out motion-reduce:transition-none ${
          dark ? "border-white/10 bg-zinc-950 text-white" : "border-zinc-200 bg-white text-zinc-900"
        } ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className={`flex h-16 shrink-0 items-center justify-between border-b px-4 ${divider}`}>
          <Link href="/" onClick={onClose} className="flex items-center gap-2.5" aria-label="Vaasi home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon_transparent.webp" alt="" width={435} height={200} className="h-8 w-auto" />
            <span className="font-serif text-2xl font-bold leading-none tracking-tight">vaasi</span>
          </Link>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className={`flex h-11 w-11 items-center justify-center rounded-full ${muted} ${hoverBg}`}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4">
          {user && (
            <div className={`mb-4 flex items-center gap-3 rounded-xl border px-3 py-3 ${divider}`}>
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                  dark ? "bg-white text-zinc-900" : "bg-zinc-900 text-white"
                }`}
              >
                {(user.username[0] ?? "?").toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{user.username}</p>
                {user.email && user.email !== user.username && (
                  <p className={`truncate text-xs ${sub}`}>{user.email}</p>
                )}
              </div>
            </div>
          )}

          <nav aria-label="Site" className="space-y-5">
            {sections.map((s) => (
              <div key={s.title}>
                <p className={`mb-1 px-3 text-[11px] font-semibold uppercase tracking-widest ${sub}`}>{s.title}</p>
                <ul className="space-y-0.5">
                  {s.links.map((l) => {
                    const active = isActive(l.href);
                    return (
                      <li key={l.href + l.label}>
                        <Link
                          href={l.href}
                          onClick={onClose}
                          aria-current={active ? "page" : undefined}
                          className={itemCls(active)}
                        >
                          {l.icon && (
                            <span aria-hidden className="flex w-5 justify-center">
                              <DrawerIcon name={l.icon} />
                            </span>
                          )}
                          {l.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className={`shrink-0 space-y-3 border-t px-4 py-4 ${divider}`}>
          {footer && (
            <div className="flex items-center justify-between">
              <span className={`text-sm ${sub}`}>Theme</span>
              {footer}
            </div>
          )}
          {!authLoading &&
            (user ? (
              <button
                type="button"
                onClick={onLogout}
                className={`min-h-11 w-full rounded-lg border px-3 py-2 text-sm font-medium ${
                  dark ? "border-white/20 text-white hover:bg-white/10" : "border-zinc-300 text-zinc-700 hover:bg-zinc-100"
                }`}
              >
                Log out
              </button>
            ) : (
              <div className="flex gap-2">
                <Link
                  href="/login"
                  onClick={onClose}
                  className={`flex min-h-11 flex-1 items-center justify-center rounded-lg border px-3 py-2 text-sm font-medium ${
                    dark ? "border-white/20 text-white hover:bg-white/10" : "border-zinc-300 text-zinc-700 hover:bg-zinc-100"
                  }`}
                >
                  Log in
                </Link>
                <Link
                  href="/register"
                  onClick={onClose}
                  className={`flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 py-2 text-sm font-semibold ${
                    dark ? "bg-white text-zinc-900 hover:bg-zinc-200" : "bg-zinc-900 text-white hover:bg-zinc-700"
                  }`}
                >
                  Sign up
                </Link>
              </div>
            ))}
        </div>
      </aside>
    </>
  );
}

/** One consistent line-icon set for the menu (emoji render differently on every OS). */
const ICON_PATHS: Record<DrawerIconName, React.ReactNode> = {
  home: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  store: (
    <>
      <path d="M6 7h12l-1 13H7z" />
      <path d="M9 7a3 3 0 0 1 6 0" />
    </>
  ),
  collections: (
    <>
      <path d="M12 3l9 5-9 5-9-5z" />
      <path d="M3 13l9 5 9-5" />
    </>
  ),
  publishers: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="1" />
      <path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-4h4v4" />
    </>
  ),
  formats: (
    <>
      <path d="M4 15v-3a8 8 0 0 1 16 0v3" />
      <rect x="3" y="14" width="4" height="6" rx="1" />
      <rect x="17" y="14" width="4" height="6" rx="1" />
    </>
  ),
  quiz: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1" />
    </>
  ),
  library: (
    <>
      <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" />
      <path d="M4 21a2 2 0 0 1 2-2h13v2" />
    </>
  ),
  wishlist: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
  offline: (
    <>
      <path d="M12 4v11" />
      <path d="M7 10l5 5 5-5" />
      <path d="M5 20h14" />
    </>
  ),
  orders: (
    <>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
      <path d="M9 8h6M9 12h6" />
    </>
  ),
  account: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  admin: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" />
    </>
  ),
  sell: (
    <>
      <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" />
      <path d="M13.5 6.5l4 4" />
    </>
  ),
};

function DrawerIcon({ name }: { name: DrawerIconName }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICON_PATHS[name]}
    </svg>
  );
}
