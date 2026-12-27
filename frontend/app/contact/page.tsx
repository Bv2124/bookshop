// Contact page. The support address comes from NEXT_PUBLIC_SUPPORT_EMAIL
// (lib/site.ts); until it is set we say so instead of showing a dead link.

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
              <p className={`mt-0.5 text-sm ${muted}`}>
                Support e-mail not configured yet — set <code>NEXT_PUBLIC_SUPPORT_EMAIL</code>.
              </p>
            )}
          </div>
        </div>
      </InfoSection>

      <InfoSection>
        <p>To help us sort things out quickly, please include:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>the username you sign in with,</li>
          <li>
            the order id shown on your{" "}
            <Link href="/orders" className={link}>Orders</Link> page (it starts with{" "}
            <code>order_</code>), and
          </li>
          <li>what you expected to happen and what happened instead.</li>
        </ul>
        <p className={muted}>
          See also our <Link href="/refunds" className={link}>refund policy</Link>,{" "}
          <Link href="/terms" className={link}>terms</Link> and{" "}
          <Link href="/privacy" className={link}>privacy policy</Link>.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
