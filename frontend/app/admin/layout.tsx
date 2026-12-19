"use client";

import AdminGuard from "@/components/admin/AdminGuard";
import AdminSidebar from "@/components/admin/AdminSidebar";
import MickyChat from "@/components/MickyChat";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AdminGuard>
      <div className="mx-auto max-w-7xl gap-6 px-4 py-6 sm:flex">
        <AdminSidebar />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
      <MickyChat audience="admin" />
    </AdminGuard>
  );
}
