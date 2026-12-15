"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import ProtectedRoute from "@/components/ProtectedRoute";
import { PageLoader } from "@/components/ui";

// Client-only: the player drives an <audio> element and reads localStorage.
const AudioPlayer = dynamic(() => import("@/components/AudioPlayer"), {
  ssr: false,
  loading: () => (
    <PageLoader label="Loading player…" />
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
