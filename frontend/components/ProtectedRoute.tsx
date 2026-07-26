"use client";

import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { Spinner } from "./ui";

/**
 * Gates its children behind authentication. While the session is loading we
 * show a spinner; if there's no user we redirect to /login (remembering where
 * the user was headed via ?next=).
 */
export default function ProtectedRoute({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !user) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [loading, user, router, pathname]);

  if (loading || !user) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-zinc-500 dark:text-zinc-400">
        <Spinner /> Loading…
      </div>
    );
  }
  return <>{children}</>;
}
