"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { requestPasswordReset } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import Container from "@/components/Container";
import { Alert, btnPrimary, card, input, label, muted, Spinner } from "@/components/ui";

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
    <Container>
      <div className="mx-auto max-w-sm">
        <h1 className="mb-2 text-center text-2xl font-bold text-zinc-900 dark:text-zinc-100">
          Forgot your password?
        </h1>
        <p className={`mb-6 text-center text-sm ${muted}`}>
          Enter the email you signed up with and we&apos;ll send you a 6-digit reset code.
        </p>
        <form onSubmit={onSubmit} className={`${card} space-y-4 p-6`}>
          {error && (
            <div role="alert">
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
        <p className="mt-4 text-center text-sm text-zinc-500 dark:text-zinc-400">
          Remembered it?{" "}
          <Link href="/login" className="font-medium text-zinc-900 underline dark:text-zinc-100">
            Log in
          </Link>
        </p>
      </div>
    </Container>
  );
}
