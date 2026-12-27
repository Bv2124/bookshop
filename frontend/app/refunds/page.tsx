// Refund & cancellation policy for digital goods (Razorpay onboarding asks
// for one alongside Terms and Privacy).

import type { Metadata } from "next";
import Link from "next/link";
import { InfoPage, InfoSection } from "@/components/PageShell";

export const metadata: Metadata = { title: "Refund policy — Vaasi" };

const link = "underline underline-offset-2 hover:text-zinc-900 dark:hover:text-white";

export default function RefundsPage() {
  return (
    <InfoPage
      title={<>Refund &amp; cancellation policy</>}
      intro={
        <>
          Everything on Vaasi is a digital item that appears in your library as soon as it&apos;s
          paid for, so there&apos;s nothing to cancel or ship.
        </>
      }
    >
      <InfoSection title="When we refund">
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
      </InfoSection>

      <InfoSection title="How to ask">
        <p>
          <Link href="/contact" className={link}>Contact us</Link> within <strong>7 days</strong>{" "}
          of the purchase, with the order id from your{" "}
          <Link href="/orders" className={link}>Orders</Link> page and a short description of the
          problem. Approved refunds go back to the original payment method through Razorpay;
          banks usually take 5–7 working days to show them.
        </p>
      </InfoSection>

      <InfoSection title="Failed or interrupted payments">
        <p>
          If a payment fails you aren&apos;t charged, and the order shows as failed on your
          Orders page. If money left your account but the order didn&apos;t complete, the amount
          is normally reversed automatically by Razorpay or your bank within 5–7 working days.
          If it isn&apos;t, contact us with the order id and we&apos;ll sort it out.
        </p>
      </InfoSection>

      <InfoSection title="Free items">
        <p>Free items cost nothing, so there is nothing to refund.</p>
      </InfoSection>
    </InfoPage>
  );
}
