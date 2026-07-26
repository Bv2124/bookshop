"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { Spinner } from "@/components/ui";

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
    if (!user) router.replace("/login?next=/admin");
    else if (!user.is_staff) router.replace("/books");
  }, [loading, user, router]);

  if (loading || !user || !user.is_staff) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-zinc-500 dark:text-zinc-400">
        <Spinner /> Checking access…
      </div>
    );
  }
  return <>{children}</>;
}
