"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import Container from "@/components/Container";
import { Alert, btnPrimary, card, input, label, Spinner } from "@/components/ui";

function LoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/library";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(username, password);
      router.push(next);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message || "Invalid username or password."
          : "Something went wrong."
      );
      setBusy(false);
    }
  }

  return (
    <Container>
      <div className="mx-auto max-w-sm">
        <Link href="/" className="mb-6 flex flex-col items-center gap-3" aria-label="Vaasi home">
          <img src="/icon_transparent.png" alt="Vaasi" className="h-12 w-auto" />
          <span className="font-serif text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            vaasi
          </span>
        </Link>
        <h1 className="mb-6 text-center text-2xl font-bold text-zinc-900 dark:text-zinc-100">Log in</h1>
      <form onSubmit={onSubmit} className={`${card} space-y-4 p-6`}>
        {error && <Alert>{error}</Alert>}
        <div>
          <label className={label} htmlFor="username">
            Username
          </label>
          <input
            id="username"
            className={input}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
          />
        </div>
        <div>
          <label className={label} htmlFor="password">
            Password
          </label>
          <input
            id="password"
            type="password"
            className={input}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </div>
        <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
          {busy ? <Spinner /> : "Log in"}
        </button>
      </form>
      <p className="mt-4 text-center text-sm text-zinc-500 dark:text-zinc-400">
        No account?{" "}
        <Link href={params.get("next") ? `/register?next=${encodeURIComponent(params.get("next")!)}` : "/register"} className="font-medium text-zinc-900 underline dark:text-zinc-100">
          Sign up
        </Link>
        </p>
      </div>
    </Container>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
