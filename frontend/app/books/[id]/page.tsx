import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publicMediaUrl, serverGet } from "@/lib/server/api";
import { SITE_URL } from "@/lib/site";
import { absoluteUrl, bookDescription, bookJsonLd, bookTitleTag, jsonLdString } from "@/lib/seo";
import type { Book } from "@/lib/types";
import BookDetail from "./BookDetail";

type Props = { params: Promise<{ id: string }> };

/** A positive integer id, else null (the page then 404s). */
function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Public data only (no token): the signed-in, personalised copy loads in the browser.
async function fetchBook(id: number) {
  const res = await serverGet<Book>(`/books/${id}/`, 60);
  if (!res.ok) return res;
  return { ok: true as const, data: { ...res.data, cover_image: publicMediaUrl(res.data.cover_image) } };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = parseId((await params).id);
  if (id === null) notFound();
  const res = await fetchBook(id);
  // Before anything streams, so the response status is a real 404.
  if (!res.ok && res.status === 404) notFound();
  // API down: generic metadata; the client island still loads the book itself.
  if (!res.ok) return { title: "Book | Vaasi", alternates: { canonical: `/books/${id}` } };

  const book = res.data;
  const title = bookTitleTag(book);
  const description = bookDescription(book);
  const image = absoluteUrl(book.cover_image, SITE_URL);
  const url = `/books/${book.id}`;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      siteName: "Vaasi",
      type: "book",
      ...(image ? { images: [{ url: image, alt: `Cover of ${book.title}` }] } : {}),
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
    // Price for link previews / shopping crawlers.
    other: {
      "product:price:amount": Number(book.price).toFixed(2),
      "product:price:currency": "INR",
    },
  };
}

export default async function BookPage({ params }: Props) {
  const id = parseId((await params).id);
  if (id === null) notFound();
  const res = await fetchBook(id);
  if (!res.ok && res.status === 404) notFound();
  const book = res.ok ? res.data : undefined;
  return (
    <>
      {book && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdString(bookJsonLd(book, SITE_URL)) }}
        />
      )}
      <BookDetail bookId={id} initialBook={book} />
    </>
  );
}
