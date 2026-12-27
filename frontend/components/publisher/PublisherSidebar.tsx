"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconBook, IconChart, IconDashboard, IconTag, IconWallet } from "@/components/admin/icons";

interface NavItem {
  href: string;
  label: string;
  Icon: (p: { className?: string }) => React.ReactElement;
  isActive: (path: string) => boolean;
}

// "Add a book" is the primary button on the dashboard and My books, so it is not
// repeated here (Occam). SVG icons render the same on every OS.
const ITEMS: NavItem[] = [
  { href: "/publisher", label: "Dashboard", Icon: IconDashboard, isActive: (p) => p === "/publisher" },
  { href: "/publisher/books", label: "My books", Icon: IconBook, isActive: (p) => p.startsWith("/publisher/books") },
  { href: "/publisher/earnings", label: "Earnings", Icon: IconWallet, isActive: (p) => p.startsWith("/publisher/earnings") },
  { href: "/publisher/reports", label: "Reports", Icon: IconChart, isActive: (p) => p.startsWith("/publisher/reports") },
  { href: "/publisher/profile", label: "Profile", Icon: IconTag, isActive: (p) => p.startsWith("/publisher/profile") },
];

export default function PublisherSidebar() {
  const pathname = usePathname();
  return (
    <aside className="shrink-0 sm:w-56">
      <div className="sticky top-20">
        <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          Publisher studio
        </p>
        <nav aria-label="Publisher" className="flex gap-1 overflow-x-auto pb-2 sm:flex-col sm:overflow-visible sm:pb-0">
          {ITEMS.map((item) => {
            const active = item.isActive(pathname);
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
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}
