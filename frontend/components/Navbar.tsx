"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { useTheme, type ThemePref } from "@/lib/theme";

/**
 * Top bar, kept deliberately small: brand + three browse links on the left, and
 * on the right a light/dark toggle and ONE account menu that holds everything
 * personal (library, orders, account, seller tools, admin, theme, log out).
 * Phones get the same destinations in a single slide-down list.
 */
export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const { resolved, setTheme } = useTheme();
  // Menus remember the path they were opened on, so navigating anywhere closes
  // them without a setState-in-effect.
  const [menuPath, setMenuPath] = useState<string | null>(null); // mobile list
  const [userPath, setUserPath] = useState<string | null>(null); // account dropdown
  const menuOpen = menuPath === pathname;
  const userOpen = userPath === pathname;
  const closeMenu = () => setMenuPath(null);
  const userRef = useRef<HTMLDivElement>(null);

  // Escape closes either menu; a click outside closes the account dropdown.
  useEffect(() => {
    if (!menuOpen && !userOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenuPath(null);
        setUserPath(null);
      }
    }
    function onDown(e: MouseEvent) {
      if (userRef.current && !userRef.current.contains(e.target as Node)) setUserPath(null);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [menuOpen, userOpen]);

  // The navbar follows the active theme everywhere.
  const dark = resolved === "dark";

  const links = [
    { href: "/books", label: "Store" },
    { href: "/collections", label: "Collections" },
    { href: "/publishers", label: "Publishers" },
  ];
  // Seller entry point: the studio for approved publishers, the application
  // status for pending/rejected/suspended ones, "Sell on Vaasi" for everyone else.
  const pubStatus = user?.publisher_status ?? null;
  const sellerLink =
    pubStatus === "approved"
      ? { href: "/publisher", label: "Publisher dashboard" }
      : pubStatus
        ? { href: "/publisher/apply", label: "Application status" }
        : { href: "/publisher/apply", label: "Sell on Vaasi" };
  // Everything personal, in the order people reach for it.
  const accountLinks = user
    ? [
        { href: "/library", label: "My Library" },
        { href: "/orders", label: "Orders" },
        { href: "/account", label: "Account" },
      ]
    : [];
  const toolLinks = user
    ? [sellerLink, ...(user.is_staff ? [{ href: "/admin", label: "Admin console" }] : [])]
    : [{ href: "/publisher/apply", label: "Sell on Vaasi" }];
  const mobileLinks = [...links, ...accountLinks, ...toolLinks];

  async function handleLogout() {
    closeMenu();
    setUserPath(null);
    await logout();
    router.push("/books");
  }

  const headerCls = dark
    ? "border-white/10 bg-zinc-950/80 text-white"
    : "border-zinc-200 bg-white/85 text-zinc-900";
  const mutedLink = dark ? "text-zinc-300 hover:text-white" : "text-zinc-600 hover:text-zinc-900";
  const hoverBg = dark ? "hover:bg-white/10" : "hover:bg-zinc-900/5";
  const activeChip = dark ? "bg-white text-zinc-900" : "bg-zinc-900 text-white";
  const divider = dark ? "border-white/10" : "border-zinc-200";

  const navLink = (active: boolean) =>
    `whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${active ? activeChip : `${mutedLink} ${hoverBg}`}`;
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  const initial = (user?.username?.[0] ?? "?").toUpperCase();
  const itemCls = (active: boolean) =>
    `block rounded-md px-3 py-2 text-sm transition-colors ${
      active ? (dark ? "bg-white/10 font-medium text-white" : "bg-zinc-100 font-medium text-zinc-900") : `${mutedLink} ${hoverBg}`
    }`;

  return (
    <header className={`sticky top-0 z-50 border-b backdrop-blur-md ${headerCls}`}>
      <nav className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4">
        {/* Brand */}
        <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="Vaasi home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon_transparent.png" alt="" className="h-9 w-auto shrink-0" />
          <span className="font-serif text-[1.65rem] font-bold leading-none tracking-tight">vaasi</span>
        </Link>

        {/* Primary nav */}
        <div className="hidden items-center gap-1 sm:flex">
          {links.map((link) => (
            <Link key={link.href} href={link.href} className={navLink(isActive(link.href))}>
              {link.label}
            </Link>
          ))}
        </div>

        {/* Right cluster */}
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTheme(dark ? "light" : "dark")}
            title={dark ? "Switch to light theme" : "Switch to dark theme"}
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
            className={`flex h-9 w-9 items-center justify-center rounded-full ${mutedLink} ${hoverBg}`}
          >
            {dark ? <SunIcon /> : <MoonIcon />}
          </button>

          {loading ? null : user ? (
            <div ref={userRef} className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => setUserPath(userOpen ? null : pathname)}
                aria-haspopup="menu"
                aria-expanded={userOpen}
                aria-label="Account menu"
                className={`flex items-center gap-2 rounded-full border py-1 pl-1 pr-2.5 transition-colors ${divider} ${hoverBg}`}
              >
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold ${
                    dark ? "bg-white text-zinc-900" : "bg-zinc-900 text-white"
                  }`}
                >
                  {initial}
                </span>
                <span className="max-w-[8rem] truncate text-sm font-medium">{user.username}</span>
                <ChevronIcon open={userOpen} />
              </button>

              {userOpen && (
                <div
                  role="menu"
                  className={`absolute right-0 mt-2 w-64 overflow-hidden rounded-xl border p-1.5 shadow-lg ${divider} ${
                    dark ? "bg-zinc-900 text-white" : "bg-white text-zinc-900"
                  }`}
                >
                  <div className="px-3 py-2">
                    <p className="truncate text-sm font-semibold">{user.username}</p>
                    {user.email && user.email !== user.username && (
                      <p className={`truncate text-xs ${dark ? "text-zinc-400" : "text-zinc-500"}`}>{user.email}</p>
                    )}
                  </div>
                  <div className={`my-1 border-t ${divider}`} />
                  {accountLinks.map((l) => (
                    <Link key={l.href} href={l.href} role="menuitem" className={itemCls(isActive(l.href))}>
                      {l.label}
                    </Link>
                  ))}
                  <div className={`my-1 border-t ${divider}`} />
                  {toolLinks.map((l) => (
                    <Link key={l.href} href={l.href} role="menuitem" className={itemCls(isActive(l.href))}>
                      {l.label}
                    </Link>
                  ))}
                  <div className={`my-1 border-t ${divider}`} />
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className={`text-sm ${dark ? "text-zinc-400" : "text-zinc-500"}`}>Theme</span>
                    <ThemeControl dark={dark} />
                  </div>
                  <div className={`my-1 border-t ${divider}`} />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className={`block w-full rounded-md px-3 py-2 text-left text-sm font-medium ${mutedLink} ${hoverBg}`}
                  >
                    Log out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="hidden items-center gap-2 text-sm sm:flex">
              <Link href="/login" className={`rounded-md px-3 py-1.5 font-medium ${mutedLink}`}>
                Log in
              </Link>
              <Link
                href="/register"
                className={`rounded-md px-3.5 py-1.5 font-semibold ${
                  dark ? "bg-white text-zinc-900 hover:bg-zinc-200" : "bg-zinc-900 text-white hover:bg-zinc-700"
                }`}
              >
                Sign up
              </Link>
            </div>
          )}

          {/* Mobile menu toggle (the links above are hidden below sm) */}
          <button
            type="button"
            onClick={() => setMenuPath(menuOpen ? null : pathname)}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            className={`flex h-9 w-9 items-center justify-center rounded-md sm:hidden ${hoverBg}`}
          >
            {menuOpen ? <CloseIcon /> : <MenuIcon />}
          </button>
        </div>
      </nav>

      {menuOpen && (
        <div id="mobile-menu" className={`border-t sm:hidden ${divider}`}>
          <nav aria-label="Mobile" className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-3">
            {mobileLinks.map((link) => (
              <Link
                key={link.href + link.label}
                href={link.href}
                onClick={closeMenu}
                aria-current={isActive(link.href) ? "page" : undefined}
                className={navLink(isActive(link.href))}
              >
                {link.label}
              </Link>
            ))}
            {!loading && (
              <div className={`mt-2 flex items-center gap-2 border-t pt-3 text-sm ${divider}`}>
                {user ? (
                  <>
                    <span className={`mr-auto truncate ${dark ? "text-zinc-400" : "text-zinc-500"}`}>
                      Signed in as{" "}
                      <span className={dark ? "font-medium text-white" : "font-medium text-zinc-900"}>
                        {user.username}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className={`rounded-md border px-3 py-1.5 font-medium ${
                        dark
                          ? "border-white/20 text-white hover:bg-white/10"
                          : "border-zinc-300 text-zinc-700 hover:bg-zinc-100"
                      }`}
                    >
                      Log out
                    </button>
                  </>
                ) : (
                  <>
                    <Link
                      href="/login"
                      onClick={closeMenu}
                      className={`flex-1 rounded-md border px-3 py-1.5 text-center font-medium ${
                        dark ? "border-white/20 text-white hover:bg-white/10" : "border-zinc-300 text-zinc-700 hover:bg-zinc-100"
                      }`}
                    >
                      Log in
                    </Link>
                    <Link
                      href="/register"
                      onClick={closeMenu}
                      className={`flex-1 rounded-md px-3 py-1.5 text-center font-semibold ${
                        dark ? "bg-white text-zinc-900 hover:bg-zinc-200" : "bg-zinc-900 text-white hover:bg-zinc-700"
                      }`}
                    >
                      Sign up
                    </Link>
                  </>
                )}
              </div>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`transition-transform ${open ? "rotate-180" : ""}`}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

/** Light / System / Dark segmented control. Reflects the stored preference. */
function ThemeControl({ dark }: { dark: boolean }) {
  const { theme, setTheme } = useTheme();
  const track = dark ? "border-white/10 bg-white/5" : "border-zinc-200 bg-zinc-100";
  const opts: { key: ThemePref; label: string; icon: React.ReactNode }[] = [
    { key: "light", label: "Light", icon: <SunIcon /> },
    { key: "system", label: "System", icon: <MonitorIcon /> },
    { key: "dark", label: "Dark", icon: <MoonIcon /> },
  ];
  const activeCls = dark ? "bg-zinc-700 text-white shadow" : "bg-white text-zinc-900 shadow-sm";
  const idleCls = dark ? "text-zinc-400 hover:text-white" : "text-zinc-500 hover:text-zinc-900";
  return (
    <div className={`flex items-center gap-0.5 rounded-full border p-0.5 ${track}`} role="group" aria-label="Theme">
      {opts.map((o) => (
        <button
          key={o.key}
          type="button"
          onClick={() => setTheme(o.key)}
          title={o.label}
          aria-label={o.label}
          aria-pressed={theme === o.key}
          className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
            theme === o.key ? activeCls : idleCls
          }`}
        >
          {o.icon}
        </button>
      ))}
    </div>
  );
}

function SunIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
    </svg>
  );
}

function MonitorIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M4 6h16M4 12h16M4 18h16" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}
