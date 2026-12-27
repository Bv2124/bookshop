"use client";

import { useRouter } from "next/navigation";
import PublisherBookForm from "@/components/publisher/PublisherBookForm";
import { PageHeader } from "@/components/PageKit";
import { card } from "@/components/ui";

export default function NewPublisherBookPage() {
  const router = useRouter();
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader className="!mb-2" title="Add a book" />
      <div
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up p-6 transition-shadow duration-300 hover:shadow-md`}
      >
        <PublisherBookForm onDone={(_saved, submitted) => router.push(`/publisher/books?saved=${submitted ? "submitted" : "draft"}`)} />
      </div>
    </div>
  );
}
