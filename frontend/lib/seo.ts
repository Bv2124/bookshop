// Pure builders for search-engine / social metadata: absolute URLs and JSON-LD
// (schema.org) for books, collections and certificates. Server components call
// these; they have no framework imports so vitest can cover them.

import { truncateText } from "./format";
import type { Book, Collection } from "./types";

/** Resolve a (possibly relative) URL against the site origin. */
export function absoluteUrl(url: string | null | undefined, siteUrl: string): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url, `${siteUrl.replace(/\/+$/, "")}/`).toString();
  } catch {
    return undefined;
  }
}

/** Serialise JSON-LD safely for an inline <script>: `<` is escaped so a title can
 *  never close the tag. */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function bookTitleTag(book: Pick<Book, "title" | "author_name">): string {
  return book.author_name ? `${book.title} by ${book.author_name} | Vaasi` : `${book.title} | Vaasi`;
}

export function bookDescription(book: Pick<Book, "title" | "author_name" | "description">): string {
  return (
    truncateText(book.description, 155) ||
    `${book.title}${book.author_name ? ` by ${book.author_name}` : ""} — read, listen or watch on Vaasi.`
  );
}

/** schema.org Book + Product with an Offer (price in INR) and, once reviewed, a rating. */
export function bookJsonLd(book: Book, siteUrl: string): Record<string, unknown> {
  const url = absoluteUrl(`/books/${book.id}`, siteUrl);
  const image = absoluteUrl(book.cover_image, siteUrl);
  const ld: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": ["Book", "Product"],
    name: book.title,
    url,
    description: bookDescription(book),
    ...(image ? { image } : {}),
    ...(book.author_name ? { author: { "@type": "Person", name: book.author_name } } : {}),
    ...(book.publisher_name ? { publisher: { "@type": "Organization", name: book.publisher_name } } : {}),
    ...(book.category ? { genre: book.category.name } : {}),
    ...(book.page_count ? { numberOfPages: book.page_count } : {}),
    inLanguage: "en",
    offers: {
      "@type": "Offer",
      url,
      price: Number(book.price).toFixed(2),
      priceCurrency: "INR",
      availability: book.in_stock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    },
  };
  if (book.average_rating != null && (book.review_count ?? 0) > 0) {
    ld.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Math.round(book.average_rating * 10) / 10,
      reviewCount: book.review_count,
      bestRating: 5,
      worstRating: 1,
    };
  }
  return ld;
}

/** schema.org ItemList of the books in a collection. */
export function collectionJsonLd(collection: Collection, siteUrl: string): Record<string, unknown> {
  const books = collection.books ?? [];
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: collection.title,
    url: absoluteUrl(`/collections/${collection.slug}`, siteUrl),
    description: truncateText(collection.tagline || collection.description, 155) || undefined,
    numberOfItems: books.length,
    itemListElement: books.map((b, i) => ({
      "@type": "ListItem",
      position: i + 1,
      url: absoluteUrl(`/books/${b.id}`, siteUrl),
      name: b.title,
    })),
  };
}
