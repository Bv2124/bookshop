"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import ProtectedRoute from "@/components/ProtectedRoute";
import { Spinner } from "@/components/ui";

const VideoPlayer = dynamic(() => import("@/components/VideoPlayer"), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center gap-2 py-20 text-zinc-400">
      <Spinner /> Loading player…
    </div>
  ),
});

export default function WatchPage() {
  const params = useParams<{ id: string }>();
  return (
    <ProtectedRoute>
      <div className="min-h-[calc(100vh-3.5rem)] bg-zinc-950">
        <VideoPlayer bookId={Number(params.id)} />
      </div>
    </ProtectedRoute>
  );
}
