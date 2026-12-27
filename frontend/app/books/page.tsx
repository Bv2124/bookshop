import type { Metadata } from "next";
import { serverGet } from "@/lib/server/api";
import { paths } from "@/lib/api";
import { DEFAULT_ORDERING, hasAnyFilter, parseStoreFilters, storeApiOpts } from "@/lib/filters";
import type { Book, Category, Paginated } from "@/lib/types";
import StoreClient, { type InitialStore } from "./StoreClient";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** next's searchParams -> something with `.get()` that parseStoreFilters understands. */
function asParams(sp: Record<string, string | string[] | undefined>) {
  return {
    get(name: string): string | null {
      const v = sp[name];
      return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
    },
  };
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const filters = parseStoreFilters(asParams(await searchParams));
  return {
    title: "Store | Vaasi",
    description: "Browse books you can read, listen to and watch on Vaasi — filter by category, format and price.",
    // Every filter/search combination canonicalises to the plain store page, and
    // only that one is meant to be indexed.
    alternates: { canonical: "/books" },
    ...(hasAnyFilter(filters) || filters.page > 1 || filters.ordering !== DEFAULT_ORDERING
      ? { robots: { index: false, follow: true } }
      : {}),
  };
}

export default async function StorePage({ searchParams }: Props) {
  const filters = parseStoreFilters(asParams(await searchParams));
  const path = paths.books(storeApiOpts(filters));
  // First page of exactly what the URL asks for, rendered on the server so the grid
  // is in the HTML. If the API is down the island just loads it in the browser.
  const [books, categories] = await Promise.all([
    serverGet<Paginated<Book>>(path, 60),
    serverGet<Category[]>(paths.categories(), 300),
  ]);
  const initial: InitialStore | undefined = books.ok
    ? { path, books: books.data, categories: categories.ok ? categories.data : undefined }
    : undefined;
  return <StoreClient initial={initial} />;
}
