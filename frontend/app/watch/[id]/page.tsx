"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import ProtectedRoute from "@/components/ProtectedRoute";
import { PageLoader } from "@/components/ui";

const VideoPlayer = dynamic(() => import("@/components/VideoPlayer"), {
  ssr: false,
  loading: () => (
    <PageLoader label="Loading player…" />
  ),
});

export default function WatchPage() {
  const params = useParams<{ id: string }>();
  return (
    <ProtectedRoute>
      <div className="min-h-[calc(100dvh-4rem-1px)] bg-zinc-950">
        <VideoPlayer bookId={Number(params.id)} />
      </div>
    </ProtectedRoute>
  );
}
