// Privacy policy — describes what the app actually stores (store/models.py).
// Keep it in sync when new personal data is collected.

import type { Metadata } from "next";
import Link from "next/link";
import Container from "@/components/Container";
import { muted } from "@/components/ui";

export const metadata: Metadata = { title: "Privacy policy — Vaasi" };

const h2 = "mt-8 text-lg font-semibold text-zinc-900 dark:text-zinc-100";
const link = "underline underline-offset-2 hover:text-zinc-900 dark:hover:text-white";

export default function PrivacyPage() {
  return (
    <Container className="max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
        Privacy policy
      </h1>
      <p className={`mt-2 text-sm ${muted}`}>
        We collect only what we need to run your account and your library.
      </p>

      <div className="space-y-3 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
        <h2 className={h2}>What we store</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Account:</strong> your username, your e-mail address if you give one, and
            your password in hashed form (we never store the password itself).
          </li>
          <li>
            <strong>Purchases:</strong> what you bought, the amount, the date, and the Razorpay
            order and payment ids for each payment attempt.
          </li>
          <li>
            <strong>Reading activity:</strong> your progress (last page, audio and video
            position) and the bookmarks, notes and reviews you create.
          </li>
        </ul>

        <h2 className={h2}>What we don&apos;t store</h2>
        <p>
          Card, UPI and bank details are entered in Razorpay&apos;s checkout and handled by
          Razorpay under its own privacy policy; they never reach our servers.
        </p>

        <h2 className={h2}>How we use it</h2>
        <p>
          To sign you in, give you access to what you own, sync your progress across devices,
          answer support requests and keep records of payments. We don&apos;t sell your data or
          use it for advertising.
        </p>

        <h2 className={h2}>On your device</h2>
        <p>
          The site keeps your sign-in token, your light/dark theme choice and a random visitor
          number in your browser&apos;s local storage. We use the number only to count, on our own
          servers, how people move through the store. We don&apos;t use advertising or tracking
          cookies.
        </p>

        <h2 className={h2}>Who else sees it</h2>
        <p>
          Razorpay (to process payments) and our hosting providers (to run the service). Reviews
          you post are public and shown with your username.
        </p>

        <h2 className={h2}>Your choices</h2>
        <p>
          You can edit or delete your reviews at any time. To get a copy of your data or close
          your account, <Link href="/contact" className={link}>contact us</Link>. We keep payment
          records for as long as the law requires.
        </p>
      </div>
    </Container>
  );
}
