"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { useTheme, type ThemePref } from "@/lib/theme";

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const { resolved } = useTheme();

  // The navbar follows the active theme everywhere.
  const dark = resolved === "dark";

  const links = [
    { href: "/books", label: "Store" },
    { href: "/collections", label: "Collections" },
    ...(user ? [{ href: "/library", label: "My Library" }] : []),
  ];

  async function handleLogout() {
    await logout();
    router.push("/books");
  }

  const headerCls = dark
    ? "border-white/10 bg-zinc-950/80 text-white"
    : "border-zinc-200 bg-white/85 text-zinc-900";
  const mutedLink = dark ? "text-zinc-300 hover:text-white" : "text-zinc-600 hover:text-zinc-900";
  const hoverBg = dark ? "hover:bg-white/10" : "hover:bg-zinc-900/5";
  const activeChip = dark ? "bg-white text-zinc-900" : "bg-zinc-900 text-white";

  const navLink = (active: boolean) =>
    `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${active ? activeChip : `${mutedLink} ${hoverBg}`}`;

  return (
    <header className={`sticky top-0 z-50 border-b backdrop-blur-md ${headerCls}`}>
      <nav className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4">
        {/* Brand */}
        <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="Vaasi home">
          <img src="/icon_transparent.png" alt="" className="h-9 w-auto shrink-0" />
          <span className="font-serif text-[1.65rem] font-bold leading-none tracking-tight">vaasi</span>
        </Link>

        {/* Primary nav */}
        <div className="hidden items-center gap-1 sm:flex">
          {links.map((link) => (
            <Link key={link.href} href={link.href} className={navLink(pathname.startsWith(link.href))}>
              {link.label}
            </Link>
          ))}
        </div>

        {/* Right cluster */}
        <div className="ml-auto flex items-center gap-3">
          <ThemeControl dark={dark} />

          {loading ? null : user ? (
            <div className="flex items-center gap-3 text-sm">
              {user.is_staff && (
                <Link href="/admin" className={navLink(pathname.startsWith("/admin"))}>
                  ⚙ Admin
                </Link>
              )}
              <span className={`hidden sm:inline ${dark ? "text-zinc-400" : "text-zinc-500"}`}>
                Hi,{" "}
                <span className={dark ? "font-medium text-white" : "font-medium text-zinc-900"}>
                  {user.username}
                </span>
              </span>
              <button
                onClick={handleLogout}
                className={`rounded-md border px-3 py-1.5 font-medium ${
                  dark
                    ? "border-white/20 text-white hover:bg-white/10"
                    : "border-zinc-300 text-zinc-700 hover:bg-zinc-100"
                }`}
              >
                Log out
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-sm">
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
        </div>
      </nav>
    </header>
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
