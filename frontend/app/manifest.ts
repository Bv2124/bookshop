import type { MetadataRoute } from "next";

// Web app manifest — makes Vaasi installable (Add to Home Screen / desktop PWA)
// so it can be launched like a native app across devices.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Vaasi — Read. Listen. Watch. Repeat.",
    short_name: "Vaasi",
    description: "Buy once, then read, listen, and watch — anywhere, on any device.",
    start_url: "/",
    display: "standalone",
    background_color: "#0a0a0c",
    theme_color: "#0a0a0c",
    icons: [
      { src: "/favicon_192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/favicon_512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/appicon_dark_card.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
