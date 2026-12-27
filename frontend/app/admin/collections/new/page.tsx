"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Collection } from "@/lib/types";
import CollectionForm from "@/components/admin/CollectionForm";
import { PageHeader } from "@/components/PageKit";
import { card } from "@/components/ui";

export default function NewCollectionPage() {
  const router = useRouter();
  return (
    <div className="max-w-3xl">
      <Link
        href="/admin/collections"
        className="anim-fade-up inline-block text-sm text-zinc-500 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
      >
        ← Back to collections
      </Link>
      <PageHeader title="New collection" className="mt-1 !mb-4" />
      <div
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up p-6 transition-shadow duration-300 hover:shadow-md`}
      >
        <CollectionForm
          onSaved={(saved: Collection) => router.push(`/admin/collections/${saved.slug}/edit`)}
        />
      </div>
    </div>
  );
}
