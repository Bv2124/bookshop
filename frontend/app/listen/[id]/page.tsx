"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import ProtectedRoute from "@/components/ProtectedRoute";
import { Spinner } from "@/components/ui";

// Client-only: the player drives an <audio> element and reads localStorage.
const AudioPlayer = dynamic(() => import("@/components/AudioPlayer"), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center gap-2 py-20 text-zinc-500 dark:text-zinc-400">
      <Spinner /> Loading player…
    </div>
  ),
});

export default function ListenPage() {
  const params = useParams<{ id: string }>();
  return (
    <ProtectedRoute>
      <AudioPlayer bookId={Number(params.id)} />
    </ProtectedRoute>
  );
}
