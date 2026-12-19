"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  isActive: (path: string) => boolean;
}

const ITEMS: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: "📊", isActive: (p) => p === "/admin" },
  {
    href: "/admin/setup",
    label: "System setup",
    icon: "⚙️",
    isActive: (p) => p.startsWith("/admin/setup"),
  },
  {
    href: "/admin/books",
    label: "Books",
    icon: "📚",
    isActive: (p) => p.startsWith("/admin/books") && p !== "/admin/books/new",
  },
  {
    href: "/admin/books/new",
    label: "Add books",
    icon: "➕",
    isActive: (p) => p === "/admin/books/new",
  },
  {
    href: "/admin/collections",
    label: "Collections",
    icon: "🗂️",
    isActive: (p) => p.startsWith("/admin/collections"),
  },
  {
    href: "/admin/users",
    label: "Users",
    icon: "👤",
    isActive: (p) => p.startsWith("/admin/users"),
  },
  {
    href: "/admin/publishers",
    label: "Publishers",
    icon: "🏢",
    isActive: (p) => p.startsWith("/admin/publishers"),
  },
  {
    href: "/admin/submissions",
    label: "Book submissions",
    icon: "📥",
    isActive: (p) => p.startsWith("/admin/submissions"),
  },
  {
    href: "/admin/reports",
    label: "Payout report",
    icon: "💸",
    isActive: (p) => p.startsWith("/admin/reports"),
  },
];

export default function AdminSidebar() {
  const pathname = usePathname();

  return (
    <aside className="shrink-0 sm:w-56">
      <div className="sticky top-20">
        <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          Admin console
        </p>
        <nav className="flex gap-1 overflow-x-auto sm:flex-col sm:overflow-visible">
          {ITEMS.map((item) => {
            const active = item.isActive(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "bg-zinc-900 text-white shadow-sm dark:bg-zinc-100 dark:text-zinc-900"
                    : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                }`}
              >
                <span className="text-base leading-none" aria-hidden>{item.icon}</span>
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}
