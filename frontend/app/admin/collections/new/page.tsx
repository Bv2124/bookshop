"use client";

import { useRouter } from "next/navigation";
import type { Collection } from "@/lib/types";
import CollectionForm from "@/components/admin/CollectionForm";
import { PageHeader } from "@/components/PageKit";
import { BackLink, card } from "@/components/ui";

export default function NewCollectionPage() {
  const router = useRouter();
  return (
    <div className="max-w-3xl">
      <BackLink href="/admin/collections" className="anim-fade-up -ml-1">
        Back to collections
      </BackLink>
      <PageHeader title="New collection" className="mt-1 !mb-4" />
      <div
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up p-6`}
      >
        <CollectionForm
          onSaved={(saved: Collection) => router.push(`/admin/collections/${saved.slug}/edit?created=1`)}
        />
      </div>
    </div>
  );
}
