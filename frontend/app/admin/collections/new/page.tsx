"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Collection } from "@/lib/types";
import CollectionForm from "@/components/admin/CollectionForm";
import { card } from "@/components/ui";

export default function NewCollectionPage() {
  const router = useRouter();
  return (
    <div className="max-w-3xl">
      <div className="mb-5">
        <Link href="/admin/collections" className="text-sm text-zinc-500 dark:text-zinc-400 hover:text-zinc-900">
          ← Back to collections
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-zinc-900 dark:text-zinc-100">New collection</h1>
      </div>
      <div className={`${card} p-6`}>
        <CollectionForm
          onSaved={(saved: Collection) => router.push(`/admin/collections/${saved.slug}/edit`)}
        />
      </div>
    </div>
  );
}
