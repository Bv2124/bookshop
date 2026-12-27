"use client";

import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { PageLoader } from "./ui";

/**
 * Gates its children behind authentication. While the session is loading we
 * show a spinner; if there's no user we redirect to /login (remembering where
 * the user was headed via ?next=, query string included — e.g. the checkout
 * item or reader page — so nothing has to be picked again after logging in).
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
      // window.location (not useSearchParams) so callers need no Suspense
      // boundary; this only runs in the browser.
      const target = `${pathname}${window.location.search}`;
      router.replace(`/login?next=${encodeURIComponent(target)}`);
    }
  }, [loading, user, router, pathname]);

  if (loading || !user) {
    return (
      <PageLoader label="Loading…" />
    );
  }
  return <>{children}</>;
}
