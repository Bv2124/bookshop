// Contact page. The support address comes from NEXT_PUBLIC_SUPPORT_EMAIL
// (lib/site.ts); until it is set we say so instead of showing a dead link.

import type { Metadata } from "next";
import Link from "next/link";
import Container from "@/components/Container";
import { card, muted } from "@/components/ui";
import { SUPPORT_EMAIL } from "@/lib/site";

export const metadata: Metadata = { title: "Contact — Vaasi" };

const link = "underline underline-offset-2 hover:text-zinc-900 dark:hover:text-white";

export default function ContactPage() {
  return (
    <Container className="max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
        Contact us
      </h1>
      <p className={`mt-2 text-sm ${muted}`}>
        Questions about an order, a payment, or a book that won&apos;t open? Write to us and
        we&apos;ll get back to you, usually within two working days.
      </p>

      <div className={`${card} mt-6 p-5`}>
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Support e-mail</h2>
        {SUPPORT_EMAIL ? (
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="mt-1 inline-block text-base font-medium text-zinc-900 underline underline-offset-2 hover:text-zinc-700 dark:text-zinc-100 dark:hover:text-white"
          >
            {SUPPORT_EMAIL}
          </a>
        ) : (
          <p className={`mt-1 text-sm ${muted}`}>
            Support e-mail not configured yet — set <code>NEXT_PUBLIC_SUPPORT_EMAIL</code>.
          </p>
        )}
      </div>

      <div className="mt-6 space-y-2 text-sm text-zinc-700 dark:text-zinc-300">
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
      </div>
    </Container>
  );
}
