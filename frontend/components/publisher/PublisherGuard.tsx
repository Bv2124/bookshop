"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { Alert, btnPrimary, card, PageLoader } from "@/components/ui";

/**
 * Gates /publisher/*. Signed-out visitors go to login; people who never applied
 * go to the application form; applicants who aren't approved (yet) see a status
 * panel instead of the seller tools. The backend enforces all of this itself —
 * this is just UX.
 */
export default function PublisherGuard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const onApply = pathname === "/publisher/apply";
  const status = user?.publisher_status ?? null;

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    else if (!status && !onApply) router.replace("/publisher/apply");
  }, [loading, user, status, onApply, pathname, router]);

  if (loading || !user || (!status && !onApply)) {
    return <PageLoader label="Checking access…" />;
  }
  // The apply page handles every status itself.
  if (onApply || status === "approved") return <>{children}</>;

  return (
    <div className={`${card} anim-fade-up mx-auto max-w-xl space-y-3 p-6`}>
      {status === "pending" && (
        <>
          <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">Application under review</h1>
          <Alert kind="info">
            Thanks for applying. We&apos;ll email you as soon as an admin has reviewed your application.
            You can start adding books once you&apos;re approved.
          </Alert>
        </>
      )}
      {status === "rejected" && (
        <>
          <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">Application not approved</h1>
          <Alert>We couldn&apos;t approve your application. You can update your details and apply again.</Alert>
          <Link href="/publisher/apply" className={btnPrimary}>Update application</Link>
        </>
      )}
      {status === "suspended" && (
        <>
          <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">Publisher account suspended</h1>
          <Alert>
            Your books are hidden from the store while your account is suspended. Please contact support
            if you think this is a mistake.
          </Alert>
        </>
      )}
    </div>
  );
}
