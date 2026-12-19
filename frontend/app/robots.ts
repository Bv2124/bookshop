import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  const origin = SITE_URL.replace(/\/+$/, "");
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/admin",
          // "/publisher" alone would also match the public /publishers pages.
          "/publisher/",
          "/publisher$",
          "/library",
          "/checkout",
          "/account",
          "/orders",
          "/read",
          "/listen",
          "/watch",
          "/offline",
          "/wishlist",
          "/api/",
        ],
      },
    ],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
