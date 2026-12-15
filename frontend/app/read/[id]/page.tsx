"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import ProtectedRoute from "@/components/ProtectedRoute";
import { PageLoader } from "@/components/ui";

// pdf.js touches the DOM/Worker, so the reader must not render on the server.
const PdfReader = dynamic(() => import("@/components/PdfReader"), {
  ssr: false,
  loading: () => (
    <PageLoader label="Loading reader…" />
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
