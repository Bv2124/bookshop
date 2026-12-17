"use client";

import { useRouter } from "next/navigation";
import PublisherBookForm from "@/components/publisher/PublisherBookForm";
import { card } from "@/components/ui";

export default function NewPublisherBookPage() {
  const router = useRouter();
  return (
    <div className="max-w-3xl">
      <h1 className="mb-5 text-2xl font-bold text-zinc-900 dark:text-zinc-100">Add a book</h1>
      <div className={`${card} p-6`}>
        <PublisherBookForm onDone={(_saved, submitted) => router.push(`/publisher/books?saved=${submitted ? "submitted" : "draft"}`)} />
      </div>
    </div>
  );
}
