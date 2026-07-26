"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import ProtectedRoute from "@/components/ProtectedRoute";
import { Spinner } from "@/components/ui";

// pdf.js touches the DOM/Worker, so the reader must not render on the server.
const PdfReader = dynamic(() => import("@/components/PdfReader"), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center gap-2 py-20 text-zinc-500 dark:text-zinc-400">
      <Spinner /> Loading reader…
    </div>
  ),
});

export default function ReadPage() {
  const params = useParams<{ id: string }>();
  return (
    <ProtectedRoute>
      <PdfReader bookId={Number(params.id)} />
    </ProtectedRoute>
  );
}
