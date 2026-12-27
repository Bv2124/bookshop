// Privacy policy — describes what the app actually stores (store/models.py).
// Keep it in sync when new personal data is collected.

import type { Metadata } from "next";
import Link from "next/link";
import { InfoPage, InfoSection } from "@/components/PageShell";

export const metadata: Metadata = { title: "Privacy policy — Vaasi" };

const link = "underline underline-offset-2 hover:text-zinc-900 dark:hover:text-white";

export default function PrivacyPage() {
  return (
    <InfoPage
      title="Privacy policy"
      intro="We collect only what we need to run your account and your library."
    >
      <InfoSection title="What we store">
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
      </InfoSection>

      <InfoSection title={<>What we don&apos;t store</>}>
        <p>
          Card, UPI and bank details are entered in Razorpay&apos;s checkout and handled by
          Razorpay under its own privacy policy; they never reach our servers.
        </p>
      </InfoSection>

      <InfoSection title="How we use it">
        <p>
          To sign you in, give you access to what you own, sync your progress across devices,
          answer support requests and keep records of payments. We don&apos;t sell your data or
          use it for advertising.
        </p>
      </InfoSection>

      <InfoSection title="On your device">
        <p>
          The site keeps your sign-in token, your light/dark theme choice and a random visitor
          number in your browser&apos;s local storage. We use the number only to count, on our own
          servers, how people move through the store. We don&apos;t use advertising or tracking
          cookies.
        </p>
      </InfoSection>

      <InfoSection title="Who else sees it">
        <p>
          Razorpay (to process payments) and our hosting providers (to run the service). Reviews
          you post are public and shown with your username.
        </p>
      </InfoSection>

      <InfoSection title="Your choices">
        <p>
          You can edit or delete your reviews at any time. To get a copy of your data or close
          your account, <Link href="/contact" className={link}>contact us</Link>. We keep payment
          records for as long as the law requires.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
