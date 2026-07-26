import type { Metadata } from "next";
import "./globals.css";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { AuthProvider } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Vaasi — Read. Listen. Watch. Repeat.",
  description: "Buy once, then read, listen, and watch — anywhere, on any device.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <Navbar />
          {/* Full-bleed by default; content pages wrap themselves in <Container>. */}
          <main className="min-h-[calc(100vh-3.5rem)]">{children}</main>
          <Footer />
        </AuthProvider>
      </body>
    </html>
  );
}
