"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { getCollection } from "@/lib/api";
import type { Collection } from "@/lib/types";
import CollectionForm from "@/components/admin/CollectionForm";
import { Alert, btnSecondary, card, Spinner } from "@/components/ui";

export default function EditCollectionPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [collection, setCollection] = useState<Collection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(() => {
    getCollection(slug)
      .then(setCollection)
      .catch(() => setError("Couldn't load that collection."));
  }, [slug]);

  useEffect(load, [load]);

  if (error && !collection) return <Alert>{error}</Alert>;
  if (!collection)
    return (
      <div className="flex justify-center py-20 text-zinc-400">
        <Spinner />
      </div>
    );

  return (
    <div className="max-w-3xl">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/admin/collections" className="text-sm text-zinc-500 hover:text-zinc-900">
            ← Back to collections
          </Link>
          <h1 className="mt-1 text-2xl font-bold text-zinc-900">Edit “{collection.title}”</h1>
        </div>
        <Link href={`/collections/${collection.slug}`} target="_blank" className={btnSecondary}>
          View public page
        </Link>
      </div>

      {saved && (
        <div className="mb-4">
          <Alert kind="info">Saved. Changes are live.</Alert>
        </div>
      )}

      <div className={`${card} p-6`}>
        {/* key on the books length so the picker resets if reloaded */}
        <CollectionForm
          collection={collection}
          onSaved={() => {
            setSaved(true);
            load(); // refetch detail (write response omits books/counts)
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      </div>
    </div>
  );
}
