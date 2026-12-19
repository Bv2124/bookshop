import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { serverGet } from "@/lib/server/api";
import { SITE_URL } from "@/lib/site";
import { truncateText } from "@/lib/format";
import { absoluteUrl, collectionJsonLd, jsonLdString } from "@/lib/seo";
import type { Collection } from "@/lib/types";
import CollectionClient from "./CollectionClient";

type Props = { params: Promise<{ slug: string }> };

const fetchCollection = (slug: string) =>
  serverGet<Collection>(`/collections/${encodeURIComponent(slug)}/`, 60);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const res = await fetchCollection(slug);
  // Throwing here (before anything streams) is what makes the HTTP status a real 404
  // even with a root loading.tsx; the page body calls notFound() again for safety.
  if (!res.ok && res.status === 404) notFound();
  if (!res.ok) return { title: "Collection | Vaasi", alternates: { canonical: `/collections/${slug}` } };
  const c = res.data;
  const title = `${c.title} | Vaasi collection`;
  const description =
    truncateText(c.tagline || c.description, 155) || `${c.book_count} books in the ${c.title} collection on Vaasi.`;
  const image = absoluteUrl(c.cover_image ?? c.promo_image, SITE_URL);
  const url = `/collections/${c.slug}`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: "website", siteName: "Vaasi", ...(image ? { images: [{ url: image, alt: c.title }] } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title, description, ...(image ? { images: [image] } : {}) },
  };
}

export default async function CollectionPage({ params }: Props) {
  const { slug } = await params;
  const res = await fetchCollection(slug);
  if (!res.ok && res.status === 404) notFound();
  const collection = res.ok ? res.data : undefined;
  return (
    <>
      {collection && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdString(collectionJsonLd(collection, SITE_URL)) }}
        />
      )}
      <CollectionClient slug={slug} initialCollection={collection} />
    </>
  );
}
