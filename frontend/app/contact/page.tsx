// Contact page. The support address comes from NEXT_PUBLIC_SUPPORT_EMAIL
// (lib/site.ts); until it is set we show a customer-friendly fallback (never
// the env var name) instead of a dead link.

import type { Metadata } from "next";
import Link from "next/link";
import { InfoPage, InfoSection } from "@/components/PageShell";
import { muted } from "@/components/ui";
import { SUPPORT_EMAIL } from "@/lib/site";

export const metadata: Metadata = { title: "Contact — Vaasi" };

const link = "underline underline-offset-2 hover:text-zinc-900 dark:hover:text-white";

export default function ContactPage() {
  return (
    <InfoPage
      title="Contact us"
      intro={
        <>
          Questions about an order, a payment, or a book that won&apos;t open? Write to us and
          we&apos;ll get back to you, usually within two working days.
        </>
      }
    >
      <InfoSection>
        <div className="flex items-center gap-4 rounded-xl bg-violet-50/70 p-4 dark:bg-violet-500/10">
          <span
            aria-hidden="true"
            className="anim-pop flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-lg shadow-sm dark:bg-white/10"
          >
            ✉️
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Support e-mail</h2>
            {SUPPORT_EMAIL ? (
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="mt-0.5 inline-block break-all text-base font-medium text-zinc-900 underline underline-offset-2 hover:text-zinc-700 dark:text-zinc-100 dark:hover:text-white"
              >
                {SUPPORT_EMAIL}
              </a>
            ) : (
              // Never show configuration details to customers: point them at
              // the pre-filled help on their orders instead.
              <p className={`mt-0.5 text-sm ${muted}`}>
                Our support inbox is being set up. For anything about a purchase, open{" "}
                <Link href="/orders" className={link}>your orders</Link> — each order shows its id and
                payment status.
              </p>
            )}
          </div>
        </div>
      </InfoSection>

      <InfoSection>
        <p>
          <strong className="font-semibold">About an order?</strong> Open{" "}
          <Link href="/orders" className={link}>your orders</Link> and tap &ldquo;Get help with this
          order&rdquo; — the email arrives with your username, order id and item already filled in.
        </p>
        <p>For anything else, tell us what you expected to happen and what happened instead.</p>
        <p className={muted}>
          See also our <Link href="/refunds" className={link}>refund policy</Link>,{" "}
          <Link href="/terms" className={link}>terms</Link> and{" "}
          <Link href="/privacy" className={link}>privacy policy</Link>.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
