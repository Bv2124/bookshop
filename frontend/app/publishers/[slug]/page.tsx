import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { serverGet } from "@/lib/server/api";
import { SITE_URL } from "@/lib/site";
import { truncateText } from "@/lib/format";
import { absoluteUrl } from "@/lib/seo";
import type { PublisherPublic } from "@/lib/types";
import PublisherClient from "./PublisherClient";

type Props = { params: Promise<{ slug: string }> };

const fetchPublisher = (slug: string) =>
  serverGet<PublisherPublic>(`/publishers/${encodeURIComponent(slug)}/`, 60);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const res = await fetchPublisher(slug);
  // Throwing here (before anything streams) is what makes the HTTP status a real 404
  // even with a root loading.tsx; the page body calls notFound() again for safety.
  if (!res.ok && res.status === 404) notFound();
  if (!res.ok) return { title: "Publisher | Vaasi", alternates: { canonical: `/publishers/${slug}` } };
  const p = res.data;
  const title = `${p.display_name} — publisher | Vaasi`;
  const description =
    truncateText(p.bio, 155) || `Books from ${p.display_name} on Vaasi — ${p.book_count} to read, listen to or watch.`;
  const image = absoluteUrl(p.logo, SITE_URL);
  const url = `/publishers/${p.slug}`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: "website", siteName: "Vaasi", ...(image ? { images: [{ url: image, alt: p.display_name }] } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title, description, ...(image ? { images: [image] } : {}) },
  };
}

export default async function PublisherPage({ params }: Props) {
  const { slug } = await params;
  const res = await fetchPublisher(slug);
  if (!res.ok && res.status === 404) notFound();
  return <PublisherClient slug={slug} initialPublisher={res.ok ? res.data : undefined} />;
}
