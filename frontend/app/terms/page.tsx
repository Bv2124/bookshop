// Terms of use — plain-language defaults for a digital bookstore. Have them
// reviewed before relying on them legally.

import type { Metadata } from "next";
import Link from "next/link";
import Container from "@/components/Container";
import { muted } from "@/components/ui";

export const metadata: Metadata = { title: "Terms of use — Vaasi" };

const h2 = "mt-8 text-lg font-semibold text-zinc-900 dark:text-zinc-100";
const link = "underline underline-offset-2 hover:text-zinc-900 dark:hover:text-white";

export default function TermsPage() {
  return (
    <Container className="max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
        Terms of use
      </h1>
      <p className={`mt-2 text-sm ${muted}`}>
        These terms apply when you create an account on Vaasi or get anything from it.
      </p>

      <div className="space-y-3 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
        <h2 className={h2}>What you&apos;re buying</h2>
        <p>
          Vaasi sells digital editions — PDF books, audiobooks and videos — one at a time or as
          collections. When you buy an item you get a personal, non-exclusive, non-transferable
          licence to read, listen to or watch it through your Vaasi account. You don&apos;t buy
          the copyright, and nothing physical is shipped.
        </p>

        <h2 className={h2}>What you may not do</h2>
        <p>
          Please don&apos;t resell, share, redistribute, publicly perform or upload purchased
          content elsewhere, and don&apos;t try to get around the access controls that protect
          it. An account is for one person; we may suspend an account that is used to share
          content or to abuse the service.
        </p>

        <h2 className={h2}>Prices and payment</h2>
        <p>
          Prices are shown in Indian Rupees (INR) and charged through Razorpay. An item is added
          to your library once Razorpay confirms the payment. Free items are added to your
          library straight away, without a charge.
        </p>

        <h2 className={h2}>Your account</h2>
        <p>
          Keep your password to yourself — you&apos;re responsible for activity on your account.
          If you think someone else has access to it, change your password and{" "}
          <Link href="/contact" className={link}>contact us</Link>.
        </p>

        <h2 className={h2}>Availability</h2>
        <p>
          We work to keep the store and your library available, but we can&apos;t promise
          uninterrupted access. A title may be withdrawn from sale; if you already own it, it
          stays in your library.
        </p>

        <h2 className={h2}>Refunds and privacy</h2>
        <p>
          Refunds are covered by our <Link href="/refunds" className={link}>refund policy</Link>,
          and how we handle your data by our{" "}
          <Link href="/privacy" className={link}>privacy policy</Link>.
        </p>

        <h2 id="publisher-terms" className={`${h2} scroll-mt-24`}>Publisher terms</h2>
        <p>
          These apply if you{" "}
          <Link href="/publisher/apply" className={link}>apply to sell</Link> books on Vaasi.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            You must own, or be licensed to sell, everything you upload — text, audio, video
            and covers — and it must not infringe anyone&apos;s rights or break the law.
          </li>
          <li>
            Applications and every book are reviewed by us before anything goes live. We may
            reject, unpublish or remove a title, or suspend a publisher account, at our
            discretion, for example for rights complaints or misleading listings.
          </li>
          <li>
            Changing the price or files of an approved book sends it back to review, and it
            stays hidden until we approve the update.
          </li>
          <li>
            Readers pay Vaasi. For each sale we keep a commission and credit the rest to your
            balance; the rate shown in your dashboard applies to sales made while it is in
            force.
          </li>
          <li>
            Refunded sales are deducted from your balance. We pay out your balance manually, to
            the UPI ID or bank account you gave us, and may hold payouts while a dispute is
            open.
          </li>
          <li>
            A book that readers already own can&apos;t be deleted; unpublish it instead. Readers
            keep access to what they bought.
          </li>
        </ul>

        <h2 className={h2}>Changes</h2>
        <p>
          We may update these terms. The version on this page is the one that applies; if a
          change is significant we&apos;ll let signed-in readers know.
        </p>
      </div>
    </Container>
  );
}
