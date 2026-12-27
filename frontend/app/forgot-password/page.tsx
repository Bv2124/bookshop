"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { requestPasswordReset } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import { AuthCard, proseLink } from "@/components/PageShell";
import { Alert, btnPrimary, input, label, Spinner } from "@/components/ui";

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      // The server answers the same way whether or not the address has an
      // account, so we always continue to the code screen.
      await requestPasswordReset(email.trim());
      router.push(`/reset-password?email=${encodeURIComponent(email.trim())}&sent=1`);
    } catch (err) {
      setError(friendlyError(err, "Couldn't start the reset. Please try again in a moment."));
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Forgot your password?"
      intro={
        <>
          Enter the email you signed up with and we&apos;ll send you a 6-digit reset code. The email
          also reminds you of your username.
        </>
      }
      footer={
        <>
          Remembered it?{" "}
          <Link href="/login" className={proseLink}>
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {error && (
          <div role="alert" className="anim-fade-up">
            <Alert>{error}</Alert>
          </div>
        )}
        <div>
          <label className={label} htmlFor="email">
            Email
          </label>
          <input
            id="email"
            type="email"
            className={input}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            autoFocus
          />
        </div>
        <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
          {busy ? <Spinner /> : "Send reset code"}
        </button>
      </form>
    </AuthCard>
  );
}
