import type { Metadata, Viewport } from "next";
import { preconnect } from "react-dom";
import "./globals.css";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { AuthProvider } from "@/lib/auth";
import { ThemeProvider } from "@/lib/theme";
import SplashScreen from "@/components/SplashScreen";
import OfflineBanner from "@/components/OfflineBanner";
import ServerWakeNotice from "@/components/ServerWakeNotice";
import ClientBoot from "@/components/ClientBoot";
import CursorGlitter from "@/components/CursorGlitter";
import Toaster from "@/components/Toaster";
import { AudioProvider } from "@/components/media/AudioProvider";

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
// a returning visitor skips the intro splash entirely (see SplashScreen: the intro
// plays once per device, key vaasi_intro_seen_v1). The intro animation is only preloaded
// on that first visit, and not on data-saver / 2G connections.
const NO_FLASH = `(function(){try{var t=localStorage.getItem('vaasi_theme')||'system';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme:dark)').matches);if(d)document.documentElement.classList.add('dark');}catch(e){}try{if(localStorage.getItem('vaasi_intro_seen_v1')){document.documentElement.classList.add('splash-seen');}else{var cn=navigator.connection;if(!(cn&&(cn.saveData||cn.effectiveType==='2g'||cn.effectiveType==='slow-2g'))){var l=document.createElement('link');l.rel='preload';l.as='image';l.href='/vaasi-initial-load.webp';document.head.appendChild(l);}}}catch(e){}})();`;

// Optional dedicated origin for media streams (lib/api.ts mediaUrlWithTicket).
const MEDIA_ORIGIN = process.env.NEXT_PUBLIC_MEDIA_ORIGIN;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Open the connection to the media origin early so the first byte of a book or
  // track doesn't also pay for DNS + TLS.
  if (MEDIA_ORIGIN) preconnect(MEDIA_ORIGIN);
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
            <a href="#main" className="skip-link">
              Skip to main content
            </a>
            <SplashScreen />
            <Navbar />
            <ServerWakeNotice />
            <OfflineBanner />
            <ClientBoot />
            <CursorGlitter />
            <Toaster />
            {/* One audiobook engine for the whole app: playback carries on in a
                mini-player while the listener browses. */}
            <AudioProvider>
              {/* Full-bleed by default; content pages wrap themselves in <Container>. */}
              <main id="main" tabIndex={-1} className="min-h-[calc(100vh-4rem)]">{children}</main>
              <Footer />
            </AudioProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
