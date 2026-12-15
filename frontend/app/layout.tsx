import type { Metadata, Viewport } from "next";
import "./globals.css";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { AuthProvider } from "@/lib/auth";
import { ThemeProvider } from "@/lib/theme";
import SplashScreen from "@/components/SplashScreen";

import { SITE_URL as SITE } from "@/lib/site";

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

// Runs before first paint so a dark-theme visitor never sees a light flash, and so
// a repeat visit in the same session skips the splash (see SplashScreen). The intro
// GIF is only preloaded when the splash will actually play.
const NO_FLASH = `(function(){try{var t=localStorage.getItem('vaasi_theme')||'system';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme:dark)').matches);if(d)document.documentElement.classList.add('dark');}catch(e){}try{if(sessionStorage.getItem('vaasi_splash')){document.documentElement.classList.add('splash-seen');}else{var l=document.createElement('link');l.rel='preload';l.as='image';l.href='/vaasi-initial-load.gif';document.head.appendChild(l);}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: NO_FLASH }} />
        {/* Without JS the splash could never dismiss itself. */}
        <noscript>
          <style>{"#app-splash{display:none}"}</style>
        </noscript>
        <ThemeProvider>
          <AuthProvider>
            <SplashScreen />
            <Navbar />
            {/* Full-bleed by default; content pages wrap themselves in <Container>. */}
            <main className="min-h-[calc(100vh-4rem)]">{children}</main>
            <Footer />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
