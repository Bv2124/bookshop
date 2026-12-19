import type { MetadataRoute } from "next";
import { serverGet } from "@/lib/server/api";
import { SITE_URL } from "@/lib/site";
import { absoluteUrl } from "@/lib/seo";
import type { SitemapData } from "@/lib/types";

export const revalidate = 3600;

const STATIC_PATHS = ["/", "/books", "/collections", "/publishers", "/terms", "/privacy", "/refunds", "/contact"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const url = (path: string) => absoluteUrl(path, SITE_URL) ?? `${SITE_URL}${path}`;
  const entries: MetadataRoute.Sitemap = STATIC_PATHS.map((path) => ({
    url: url(path),
    changeFrequency: path === "/" || path === "/books" ? "daily" : "monthly",
    priority: path === "/" ? 1 : path === "/books" ? 0.9 : 0.4,
  }));

  const res = await serverGet<SitemapData>("/sitemap-data/", 3600);
  if (!res.ok) return entries; // API down: still publish the static pages
  const lastModified = (iso?: string) => {
    const d = iso ? new Date(iso) : null;
    return d && !Number.isNaN(d.getTime()) ? d : undefined;
  };
  for (const b of res.data.books ?? [])
    entries.push({ url: url(`/books/${b.id}`), lastModified: lastModified(b.updated_at), changeFrequency: "weekly", priority: 0.8 });
  for (const c of res.data.collections ?? [])
    entries.push({ url: url(`/collections/${c.slug}`), lastModified: lastModified(c.updated_at), changeFrequency: "weekly", priority: 0.7 });
  for (const p of res.data.publishers ?? [])
    entries.push({ url: url(`/publishers/${p.slug}`), changeFrequency: "weekly", priority: 0.6 });
  return entries;
}
