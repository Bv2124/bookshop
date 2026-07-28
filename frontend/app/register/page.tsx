"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import Container from "@/components/Container";
import { Alert, btnPrimary, card, input, label, Spinner } from "@/components/ui";

function RegisterForm() {
  const { register } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/library";

  const [form, setForm] = useState({ username: "", email: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function set(key: keyof typeof form, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setErrors({});
    setBusy(true);
    try {
      await register(form.username, form.email, form.password);
      router.push(next);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors);
        if (!Object.keys(err.fieldErrors).length) setFormError(err.message);
      } else {
        setFormError("Something went wrong.");
      }
      setBusy(false);
    }
  }

  const fieldError = (k: string) => errors[k]?.[0];

  return (
    <Container>
      <div className="mx-auto max-w-sm">
        <Link href="/" className="mb-6 flex flex-col items-center gap-3" aria-label="Vaasi home">
          <img src="/icon_transparent.png" alt="Vaasi" className="h-12 w-auto" />
          <span className="font-serif text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            vaasi
          </span>
        </Link>
        <h1 className="mb-6 text-center text-2xl font-bold text-zinc-900 dark:text-zinc-100">
          Create your account
        </h1>
      <form onSubmit={onSubmit} className={`${card} space-y-4 p-6`}>
        {formError && <Alert>{formError}</Alert>}
        <div>
          <label className={label} htmlFor="username">
            Username
          </label>
          <input
            id="username"
            className={input}
            value={form.username}
            onChange={(e) => set("username", e.target.value)}
            autoComplete="username"
          />
          {fieldError("username") && (
            <p className="mt-1 text-sm text-red-600">{fieldError("username")}</p>
          )}
        </div>
        <div>
          <label className={label} htmlFor="email">
            Email
          </label>
          <input
            id="email"
            type="email"
            className={input}
            value={form.email}
            onChange={(e) => set("email", e.target.value)}
            autoComplete="email"
          />
          {fieldError("email") && (
            <p className="mt-1 text-sm text-red-600">{fieldError("email")}</p>
          )}
        </div>
        <div>
          <label className={label} htmlFor="password">
            Password
          </label>
          <input
            id="password"
            type="password"
            className={input}
            value={form.password}
            onChange={(e) => set("password", e.target.value)}
            autoComplete="new-password"
          />
          {fieldError("password") && (
            <p className="mt-1 text-sm text-red-600">{fieldError("password")}</p>
          )}
        </div>
        <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
          {busy ? <Spinner /> : "Sign up"}
        </button>
      </form>
      <p className="mt-4 text-center text-sm text-zinc-500 dark:text-zinc-400">
        Already have an account?{" "}
        <Link href={params.get("next") ? `/login?next=${encodeURIComponent(params.get("next")!)}` : "/login"} className="font-medium text-zinc-900 underline dark:text-zinc-100">
          Log in
        </Link>
        </p>
      </div>
    </Container>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <RegisterForm />
    </Suspense>
  );
}
