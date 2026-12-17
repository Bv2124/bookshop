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
  { href: "/publisher", label: "Dashboard", icon: "📊", isActive: (p) => p === "/publisher" },
  {
    href: "/publisher/books",
    label: "My books",
    icon: "📚",
    isActive: (p) => p.startsWith("/publisher/books") && p !== "/publisher/books/new",
  },
  {
    href: "/publisher/books/new",
    label: "Add a book",
    icon: "➕",
    isActive: (p) => p === "/publisher/books/new",
  },
  { href: "/publisher/earnings", label: "Earnings", icon: "💰", isActive: (p) => p.startsWith("/publisher/earnings") },
  { href: "/publisher/reports", label: "Reports", icon: "📈", isActive: (p) => p.startsWith("/publisher/reports") },
  { href: "/publisher/profile", label: "Profile", icon: "🏷️", isActive: (p) => p.startsWith("/publisher/profile") },
];

export default function PublisherSidebar() {
  const pathname = usePathname();
  return (
    <aside className="shrink-0 sm:w-56">
      <div className="sticky top-20">
        <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          Publisher studio
        </p>
        <nav aria-label="Publisher" className="flex gap-1 overflow-x-auto sm:flex-col sm:overflow-visible">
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
                    : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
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
