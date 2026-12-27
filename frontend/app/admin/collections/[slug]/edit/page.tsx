"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { getCollection } from "@/lib/api";
import type { Collection } from "@/lib/types";
import CollectionForm from "@/components/admin/CollectionForm";
import { PageHeader } from "@/components/PageKit";
import { Alert, btnSecondary, card, PageLoader } from "@/components/ui";

export default function EditCollectionPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [collection, setCollection] = useState<Collection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // Bumped on every (re)load so the form remounts and re-seeds from fresh data.
  const [version, setVersion] = useState(0);

  const load = useCallback(() => {
    getCollection(slug)
      .then((c) => {
        setCollection(c);
        setVersion((v) => v + 1);
      })
      .catch(() => setError("Couldn't load that collection."));
  }, [slug]);

  useEffect(load, [load]);

  if (error && !collection) return <Alert>{error}</Alert>;
  if (!collection)
    return (
      <PageLoader />
    );

  return (
    <div className="max-w-3xl">
      <Link
        href="/admin/collections"
        className="anim-fade-up inline-block text-sm text-zinc-500 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
      >
        ← Back to collections
      </Link>
      <PageHeader
        title={<>Edit “{collection.title}”</>}
        className="mt-1 !mb-4"
        actions={
          <Link href={`/collections/${collection.slug}`} target="_blank" className={btnSecondary}>
            View public page
          </Link>
        }
      />

      {saved && (
        <div className="anim-pop mb-4">
          <Alert kind="info">Saved. Changes are live.</Alert>
        </div>
      )}

      <div
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up p-6 transition-shadow duration-300 hover:shadow-md`}
      >
        {/* Remount on each reload so the form re-seeds from the canonical
            server data (e.g. if the server dropped unknown book ids). */}
        <CollectionForm
          key={`${slug}:${version}`}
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
