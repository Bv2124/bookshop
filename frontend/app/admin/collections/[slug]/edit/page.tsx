"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { getCollection } from "@/lib/api";
import type { Collection } from "@/lib/types";
import CollectionForm from "@/components/admin/CollectionForm";
import { PageHeader } from "@/components/PageKit";
import { toast } from "@/lib/toast";
import { BookStatusBadge } from "@/components/publisher/StatusBadge";
import { Alert, btnSecondary, card, PageLoader } from "@/components/ui";

function EditCollectionInner() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [collection, setCollection] = useState<Collection | null>(null);
  const [error, setError] = useState<string | null>(null);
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

  // Arriving from "New collection": confirm it once, then drop the flag from the URL
  // so a reload doesn't repeat it (Peak-end).
  const search = useSearchParams();
  const router = useRouter();
  const created = search.get("created") === "1";
  useEffect(() => {
    if (!created) return;
    toast("Collection created. Add books and media, then save.", {
      tone: "success",
      action: { label: "View", href: `/collections/${slug}` },
    });
    router.replace(`/admin/collections/${slug}/edit`, { scroll: false });
  }, [created, slug, router]);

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
        title={
          <span className="flex flex-wrap items-center gap-2">
            Edit “{collection.title}” <BookStatusBadge published={collection.is_published} />
          </span>
        }
        className="mt-1 !mb-4"
        actions={
          <Link href={`/collections/${collection.slug}`} target="_blank" className={btnSecondary}>
            View public page
          </Link>
        }
      />

      <div
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up p-6`}
      >
        {/* Remount on each reload so the form re-seeds from the canonical
            server data (e.g. if the server dropped unknown book ids). */}
        <CollectionForm
          key={`${slug}:${version}`}
          collection={collection}
          onSaved={(saved) => {
            toast(saved.is_published ? "Collection saved. Changes are live." : "Collection saved as a draft.", {
              tone: "success",
            });
            load(); // refetch detail (write response omits books/counts)
          }}
        />
      </div>
    </div>
  );
}

export default function EditCollectionPage() {
  // useSearchParams (the ?created=1 flag) needs a Suspense boundary.
  return (
    <Suspense fallback={<PageLoader />}>
      <EditCollectionInner />
    </Suspense>
  );
}
