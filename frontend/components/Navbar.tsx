"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout } = useAuth();

  // The home page is a dark, immersive hero — give the navbar a matching
  // translucent dark treatment there; everywhere else stays light.
  const dark = pathname === "/";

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
    ? "border-white/10 bg-zinc-950/70 text-white backdrop-blur-md"
    : "border-zinc-200 bg-white/90 text-zinc-900 backdrop-blur";

  const mutedLink = dark ? "text-zinc-300 hover:text-white" : "text-zinc-600 hover:text-zinc-900";
  const activeChip = dark ? "bg-white text-zinc-900" : "bg-zinc-900 text-white";
  const adminCls = pathname.startsWith("/admin")
    ? activeChip
    : `${mutedLink} hover:bg-white/10`;

  return (
    <header className={`sticky top-0 z-50 border-b ${headerCls}`}>
      <nav className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
        <Link href="/" className="flex items-center gap-2" aria-label="Vaasi home">
          <img src="/icon_transparent.png" alt="Vaasi" className="h-8 w-auto shrink-0" />
          <span className="font-serif text-2xl font-bold tracking-tight">vaasi</span>
        </Link>
        <div className="flex items-center gap-1">
          {links.map((link) => {
            const active = pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  active ? activeChip : `${mutedLink} hover:bg-white/10`
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </div>

        <div className="ml-auto flex items-center gap-3 text-sm">
          {loading ? null : user ? (
            <>
              {user.is_staff && (
                <Link
                  href="/admin"
                  className={`rounded-md px-3 py-1.5 font-medium ${adminCls}`}
                >
                  ⚙ Admin
                </Link>
              )}
              <span className={dark ? "text-zinc-300" : "text-zinc-500"}>
                Hi,{" "}
                <span className={dark ? "font-medium text-white" : "font-medium text-zinc-800"}>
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
            </>
          ) : (
            <>
              <Link href="/login" className={`font-medium ${mutedLink}`}>
                Log in
              </Link>
              <Link
                href="/register"
                className={`rounded-md px-3 py-1.5 font-medium ${
                  dark ? "bg-white text-zinc-900 hover:bg-zinc-200" : "bg-zinc-900 text-white hover:bg-zinc-700"
                }`}
              >
                Sign up
              </Link>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
