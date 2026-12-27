"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { PageLoader } from "@/components/ui";

/**
 * Gates the whole /admin area behind a STAFF account. Non-staff users are
 * bounced to the store; logged-out visitors are sent to login. The backend
 * independently enforces staff-only on every admin endpoint — this is just UX.
 */
export default function AdminGuard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      // Keep the deep link (page + filters) so login returns the admin to it.
      const here = `${window.location.pathname}${window.location.search}`;
      router.replace(`/login?next=${encodeURIComponent(here)}`);
    }
    else if (!user.is_staff) router.replace("/books");
  }, [loading, user, router]);

  if (loading || !user || !user.is_staff) {
    return (
      <PageLoader label="Checking access…" />
    );
  }
  return <>{children}</>;
}
