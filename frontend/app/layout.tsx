import type { Metadata, Viewport } from "next";
import "./globals.css";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { AuthProvider } from "@/lib/auth";
import { ThemeProvider } from "@/lib/theme";

const SITE = "https://bookshop-nu-three.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: "Vaasi — Read. Listen. Watch. Repeat.",
  description: "Buy once, then read, listen, and watch — anywhere, on any device.",
  applicationName: "Vaasi",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Vaasi", statusBarStyle: "black-translucent" },
  openGraph: {
    title: "Vaasi — Read. Listen. Watch. Repeat.",
    description: "Buy once, then read, listen, and watch — anywhere, on any device.",
    url: "/",
    siteName: "Vaasi",
    type: "website",
    images: [{ url: "/lockup_white_bg.png", alt: "Vaasi" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Vaasi — Read. Listen. Watch. Repeat.",
    description: "Buy once, then read, listen, and watch — anywhere, on any device.",
    images: ["/lockup_white_bg.png"],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f7f8" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0c" },
  ],
};

// Runs before first paint so a dark-theme visitor never sees a light flash.
const NO_FLASH = `(function(){try{var t=localStorage.getItem('vaasi_theme')||'system';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme:dark)').matches);if(d)document.documentElement.classList.add('dark');}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: NO_FLASH }} />
        <ThemeProvider>
          <AuthProvider>
            <Navbar />
            {/* Full-bleed by default; content pages wrap themselves in <Container>. */}
            <main className="min-h-[calc(100vh-3.5rem)]">{children}</main>
            <Footer />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
