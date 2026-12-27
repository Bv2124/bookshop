"use client";

// Last-resort boundary: renders when the root layout itself fails, so it must
// bring its own <html> and <body> (and can't rely on the app's providers or CSS
// classes — styles are inline).

import { useEffect } from "react";
import { reportClientError } from "@/lib/reportError";

// The app stylesheet may not have loaded, so the card's entrance lives here.
const GLOBAL_ERROR_CSS = `
@keyframes ge-in{from{opacity:0;transform:translateY(10px) scale(.98)}to{opacity:1;transform:none}}
.ge-card{animation:ge-in .45s ease-out backwards}
@media (prefers-reduced-motion:reduce){.ge-card{animation:none}}
`;

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
    reportClientError(error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: "system-ui, sans-serif",
          background: "radial-gradient(ellipse 60% 45% at 50% 30%, rgba(196, 181, 253, 0.35), transparent 70%), #f7f7f8",
          color: "#18181b",
          textAlign: "center",
          padding: 24,
        }}
      >
        <style>{GLOBAL_ERROR_CSS}</style>
        <main
          className="ge-card"
          style={{
            maxWidth: 420,
            width: "100%",
            boxSizing: "border-box",
            padding: "40px 24px",
            borderRadius: 16,
            border: "1px solid #e4e4e7",
            background: "rgba(255, 255, 255, 0.8)",
            boxShadow: "0 1px 2px rgba(0, 0, 0, 0.05)",
          }}
        >
          <p style={{ margin: 0, fontSize: 13, fontWeight: 600, letterSpacing: 1, textTransform: "uppercase", opacity: 0.6 }}>
            Vaasi
          </p>
          <h1 style={{ margin: "8px 0", fontSize: 24 }}>Something went wrong</h1>
          <p style={{ margin: "0 0 20px", lineHeight: 1.5, opacity: 0.75 }}>
            We hit an unexpected problem. Your library and reading progress are safe.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              padding: "10px 18px",
              borderRadius: 8,
              border: 0,
              background: "#18181b",
              color: "#fff",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
