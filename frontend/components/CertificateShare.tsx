"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { btnPrimary, btnSecondary } from "@/components/ui";

/**
 * Share actions under a certificate: copy the verify link, the phone's share
 * sheet (when there is one) and LinkedIn's "Add licence or certification" form,
 * pre-filled so it takes one click.
 */
export default function CertificateShare({
  url,
  code,
  bookTitle,
  issuedAt,
}: {
  url: string;
  code: string;
  bookTitle: string;
  issuedAt: string;
}) {
  const { user } = useAuth();
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // navigator only exists in the browser; decide after mount to avoid a
    // hydration mismatch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const issued = new Date(issuedAt);
  const linkedIn =
    "https://www.linkedin.com/profile/add?" +
    new URLSearchParams({
      startTask: "CERTIFICATION_NAME",
      name: `Certificate of completion: ${bookTitle}`,
      organizationName: "Vaasi",
      issueYear: String(issued.getFullYear()),
      issueMonth: String(issued.getMonth() + 1),
      certUrl: url,
      certId: code,
    }).toString();

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Old browsers / insecure context: fall back to a prompt they can copy from.
      window.prompt("Copy this link", url);
      return;
    }
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }

  async function share() {
    try {
      await navigator.share({
        title: `Certificate of completion — ${bookTitle}`,
        text: `I completed the quiz for “${bookTitle}” on Vaasi.`,
        url,
      });
    } catch {
      /* cancelled */
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap justify-center gap-3">
        <a href={linkedIn} target="_blank" rel="noopener noreferrer" className={btnPrimary}>
          Add to LinkedIn
        </a>
        <button type="button" onClick={copy} className={btnSecondary} aria-live="polite">
          {copied ? "✓ Link copied" : "Copy link"}
        </button>
        {canShare && (
          <button type="button" onClick={share} className={btnSecondary}>
            Share…
          </button>
        )}
      </div>
      {user && (
        <p className="text-center text-xs text-zinc-500 dark:text-zinc-400">
          Is this yours? Change the name printed on it in{" "}
          <Link href="/account" className="underline hover:text-zinc-800 dark:hover:text-zinc-200">
            Account
          </Link>
          .
        </p>
      )}
    </div>
  );
}
