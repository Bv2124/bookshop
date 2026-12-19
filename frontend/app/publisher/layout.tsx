"use client";

import { usePathname } from "next/navigation";
import PublisherGuard from "@/components/publisher/PublisherGuard";
import PublisherSidebar from "@/components/publisher/PublisherSidebar";
import MickyChat from "@/components/MickyChat";
import { useAuth } from "@/lib/auth";

export default function PublisherLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const showSidebar = pathname !== "/publisher/apply" && user?.publisher_status === "approved";

  return (
    <PublisherGuard>
      {showSidebar ? (
        <div className="mx-auto max-w-7xl gap-6 px-4 py-6 sm:flex">
          <PublisherSidebar />
          <div className="min-w-0 flex-1">{children}</div>
          <MickyChat audience="publisher" />
        </div>
      ) : (
        <div className="mx-auto max-w-3xl px-4 py-8">{children}</div>
      )}
    </PublisherGuard>
  );
}
