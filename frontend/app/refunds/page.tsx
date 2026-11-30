// Refund & cancellation policy for digital goods (Razorpay onboarding asks
// for one alongside Terms and Privacy).

import type { Metadata } from "next";
import Link from "next/link";
import Container from "@/components/Container";
import { muted } from "@/components/ui";

export const metadata: Metadata = { title: "Refund policy — Vaasi" };

const h2 = "mt-8 text-lg font-semibold text-zinc-900 dark:text-zinc-100";
const link = "underline underline-offset-2 hover:text-zinc-900 dark:hover:text-white";

export default function RefundsPage() {
  return (
    <Container className="max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
        Refund &amp; cancellation policy
      </h1>
      <p className={`mt-2 text-sm ${muted}`}>
        Everything on Vaasi is a digital item that appears in your library as soon as it&apos;s
        paid for, so there&apos;s nothing to cancel or ship.
      </p>

      <div className="space-y-3 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
        <h2 className={h2}>When we refund</h2>
        <p>
          Digital items can&apos;t be returned, so purchases are generally final. We will refund
          you if:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>you were charged more than once for the same item,</li>
          <li>you were charged but the item never appeared in your library, or</li>
          <li>
            the file is broken or materially different from its description and we can&apos;t
            fix it.
          </li>
        </ul>

        <h2 className={h2}>How to ask</h2>
        <p>
          <Link href="/contact" className={link}>Contact us</Link> within <strong>7 days</strong>{" "}
          of the purchase, with the order id from your{" "}
          <Link href="/orders" className={link}>Orders</Link> page and a short description of the
          problem. Approved refunds go back to the original payment method through Razorpay;
          banks usually take 5–7 working days to show them.
        </p>

        <h2 className={h2}>Failed or interrupted payments</h2>
        <p>
          If a payment fails you aren&apos;t charged, and the order shows as failed on your
          Orders page. If money left your account but the order didn&apos;t complete, the amount
          is normally reversed automatically by Razorpay or your bank within 5–7 working days.
          If it isn&apos;t, contact us with the order id and we&apos;ll sort it out.
        </p>

        <h2 className={h2}>Free items</h2>
        <p>Free items cost nothing, so there is nothing to refund.</p>
      </div>
    </Container>
  );
}
