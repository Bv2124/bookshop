"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import PublisherBookForm from "@/components/publisher/PublisherBookForm";
import { PageHeader } from "@/components/PageKit";
import { card, muted } from "@/components/ui";

export default function NewPublisherBookPage() {
  const router = useRouter();
  return (
    <div className="max-w-3xl space-y-4">
      <Link
        href="/publisher/books"
        className={`anim-fade-up inline-flex min-h-11 items-center text-sm ${muted} transition-colors hover:text-zinc-900 dark:hover:text-zinc-100 sm:min-h-0`}
      >
        ← My books
      </Link>
      <PageHeader className="!mb-2" title="Add a book" />
      <div style={{ animationDelay: "60ms" }} className={`${card} anim-fade-up p-6`}>
        <PublisherBookForm onDone={(_saved, submitted) => router.push(`/publisher/books?saved=${submitted ? "submitted" : "draft"}`)} />
      </div>
    </div>
  );
}
