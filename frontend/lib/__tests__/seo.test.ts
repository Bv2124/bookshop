import { describe, expect, it } from "vitest";
import { absoluteUrl, bookDescription, bookJsonLd, bookTitleTag, collectionJsonLd, jsonLdString } from "../seo";
import { ratingLabel, readersLabel, truncateText } from "../format";
import type { Book, Collection } from "../types";

const SITE = "https://vaasi.example";
const book = {
  id: 7,
  title: "Brains <b>and</b> Learning",
  author_name: "Hannah L",
  price: "12.99",
  description: "How memory really works, and the study habits that make knowledge stick.",
  cover_image: "/media/c.webp",
  in_stock: true,
  average_rating: 4.64,
  review_count: 12,
  page_count: 220,
  category: { id: 1, name: "Education", slug: "education" },
} as unknown as Book;

describe("seo", () => {
  it("builds absolute urls", () => {
    expect(absoluteUrl("/media/c.webp", SITE)).toBe("https://vaasi.example/media/c.webp");
    expect(absoluteUrl("https://cdn.example/x.png", SITE)).toBe("https://cdn.example/x.png");
    expect(absoluteUrl(null, SITE)).toBeUndefined();
  });

  it("titles and describes", () => {
    expect(bookTitleTag(book)).toBe("Brains <b>and</b> Learning by Hannah L | Vaasi");
    expect(bookDescription({ ...book, description: "" })).toMatch(/on Vaasi/);
    expect(bookDescription(book).length).toBeLessThanOrEqual(155);
  });

  it("emits Book/Product JSON-LD with offer and rating", () => {
    const ld = bookJsonLd(book, SITE) as Record<string, any>;
    expect(ld["@type"]).toEqual(["Book", "Product"]);
    expect(ld.offers).toMatchObject({ price: "12.99", priceCurrency: "INR", availability: "https://schema.org/InStock" });
    expect(ld.aggregateRating).toMatchObject({ ratingValue: 4.6, reviewCount: 12 });
    expect(ld.image).toBe("https://vaasi.example/media/c.webp");
    expect(ld.author.name).toBe("Hannah L");
  });

  it("omits the rating without reviews and marks out-of-stock", () => {
    const ld = bookJsonLd({ ...book, review_count: 0, in_stock: false }, SITE) as Record<string, any>;
    expect(ld.aggregateRating).toBeUndefined();
    expect(ld.offers.availability).toBe("https://schema.org/OutOfStock");
  });

  it("escapes < in inline JSON", () => {
    expect(jsonLdString({ a: "</script>" })).not.toContain("<");
    expect(JSON.parse(jsonLdString({ a: "</script>" })).a).toBe("</script>");
  });

  it("lists collection books", () => {
    const ld = collectionJsonLd(
      { title: "Set", slug: "set", tagline: "t", description: "", books: [book] } as unknown as Collection,
      SITE
    ) as Record<string, any>;
    expect(ld.numberOfItems).toBe(1);
    expect(ld.itemListElement[0]).toMatchObject({ position: 1, url: "https://vaasi.example/books/7" });
  });
});

describe("social-proof labels", () => {
  it("formats rating with review count", () => {
    expect(ratingLabel(4.6, 128)).toBe("4.6 (128 reviews)");
    expect(ratingLabel(5, 1)).toBe("5 (1 review)");
    expect(ratingLabel(4, 0)).toBe("4 / 5");
    expect(ratingLabel(null, 3)).toBe("");
  });
  it("hides tiny reader counts", () => {
    expect(readersLabel(2)).toBe("");
    expect(readersLabel(3)).toBe("3 readers");
    expect(readersLabel(12345)).toBe("12,345 readers");
  });
  it("truncates at word edges", () => {
    const t = truncateText("word ".repeat(100), 30);
    expect(t.length).toBeLessThanOrEqual(30);
    expect(t.endsWith("…")).toBe(true);
    expect(truncateText("short")).toBe("short");
  });
});
