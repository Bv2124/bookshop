"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getAdminStats } from "@/lib/api";
import {
  IconBook,
  IconBuilding,
  IconDashboard,
  IconInbox,
  IconLayers,
  IconSettings,
  IconUsers,
  IconWallet,
} from "./icons";

type Counts = { publishers: number; books: number };

interface NavItem {
  href: string;
  label: string;
  Icon: (p: { className?: string }) => React.ReactElement;
  isActive: (path: string) => boolean;
  /** Which "waiting on you" count to show as a badge. */
  count?: keyof Counts;
}

// Grouped by job (Hick's law: short labelled groups instead of 9 flat items), daily review
// work near the top, rarely-needed System setup last (serial position).
const GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "",
    items: [{ href: "/admin", label: "Dashboard", Icon: IconDashboard, isActive: (p) => p === "/admin" }],
  },
  {
    label: "Review",
    items: [
      {
        href: "/admin/submissions",
        label: "Book submissions",
        Icon: IconInbox,
        isActive: (p) => p.startsWith("/admin/submissions"),
        count: "books",
      },
    ],
  },
  {
    label: "Catalogue",
    items: [
      // "Add books" lives on the Books page header, not as a second nav item.
      { href: "/admin/books", label: "Books", Icon: IconBook, isActive: (p) => p.startsWith("/admin/books") },
      {
        href: "/admin/collections",
        label: "Collections",
        Icon: IconLayers,
        isActive: (p) => p.startsWith("/admin/collections"),
      },
    ],
  },
  {
    label: "People",
    items: [
      { href: "/admin/users", label: "Users", Icon: IconUsers, isActive: (p) => p.startsWith("/admin/users") },
      {
        href: "/admin/publishers",
        label: "Publishers",
        Icon: IconBuilding,
        isActive: (p) => p.startsWith("/admin/publishers"),
        count: "publishers",
      },
    ],
  },
  {
    label: "Money",
    items: [
      { href: "/admin/reports", label: "Payout report", Icon: IconWallet, isActive: (p) => p.startsWith("/admin/reports") },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/admin/setup", label: "System setup", Icon: IconSettings, isActive: (p) => p.startsWith("/admin/setup") },
    ],
  },
];

export default function AdminSidebar() {
  const pathname = usePathname();
  const [counts, setCounts] = useState<Counts | null>(null);

  // Refresh the queue badges on every admin navigation (identical requests are
  // shared with the dashboard's own stats call).
  useEffect(() => {
    let alive = true;
    getAdminStats()
      .then((s) => {
        if (alive) setCounts({ publishers: s.pending_publishers ?? 0, books: s.pending_books ?? 0 });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pathname]);

  return (
    <aside className="shrink-0 sm:w-56">
      <div className="sticky top-20">
        <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          Admin console
        </p>
        <nav aria-label="Admin" className="flex gap-1 overflow-x-auto pb-2 sm:flex-col sm:gap-4 sm:overflow-visible sm:pb-0">
          {GROUPS.map((g) => (
            <div key={g.label || "main"} className="flex gap-1 sm:flex-col">
              {g.label && (
                <p className="hidden px-3 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 sm:block dark:text-zinc-500">
                  {g.label}
                </p>
              )}
              {g.items.map((item) => {
                const active = item.isActive(pathname);
                const n = item.count && counts ? counts[item.count] : 0;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-11 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors sm:min-h-9 ${
                      active
                        ? "bg-zinc-900 text-white shadow-sm dark:bg-zinc-100 dark:text-zinc-900"
                        : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                    }`}
                  >
                    <item.Icon className="h-4 w-4" />
                    <span className="flex-1">{item.label}</span>
                    {n > 0 && (
                      <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold leading-none tabular-nums text-white">
                        {n}
                        <span className="sr-only"> waiting</span>
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </div>
    </aside>
  );
}
