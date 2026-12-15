"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import { safeNext } from "@/lib/navigation";
import Container from "@/components/Container";
import { Alert, btnPrimary, card, input, label, muted, Spinner } from "@/components/ui";

type Field = "username" | "email" | "confirmEmail" | "password";
const FIELDS: Field[] = ["username", "email", "password"];

/** Split a DRF error into per-field messages and one form-level message, so a
 *  400 never surfaces as the generic "Request failed (400)". */
function splitErrors(err: unknown): {
  fields: Partial<Record<Field, string>>;
  form: string | null;
} {
  if (!(err instanceof ApiError)) return { fields: {}, form: "Something went wrong." };
  const fe = err.fieldErrors;
  const fields: Partial<Record<Field, string>> = {};
  for (const f of FIELDS) if (fe[f]?.[0]) fields[f] = fe[f][0];
  const form =
    fe.non_field_errors?.[0] ??
    fe.detail?.[0] ??
    (Object.keys(fields).length
      ? null
      : Object.values(fe).find((m) => m?.[0])?.[0] ?? err.message);
  return { fields, form };
}

// Mirrors Django's AUTH_PASSWORD_VALIDATORS so users see the rules up front.
const PASSWORD_RULES =
  "At least 8 characters, not just numbers, not too similar to your username.";

function RegisterForm() {
  const { register } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  // Honour ?next= like the login page, but only for same-origin paths (FE-6).
  const next = safeNext(params.get("next"));

  const [form, setForm] = useState({ username: "", email: "", confirmEmail: "", password: "" });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function set(key: keyof typeof form, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setErrors({});
    // Typo guard: the code is mailed to this address and there's no other way in.
    if (form.email.trim().toLowerCase() !== form.confirmEmail.trim().toLowerCase()) {
      setErrors({ confirmEmail: "The email addresses don't match." });
      return;
    }
    setBusy(true);
    try {
      const result = await register(form.username, form.email.trim(), form.password);
      // No session yet: the account is only usable once the emailed code is entered.
      const qs = new URLSearchParams({
        username: result.username,
        email: result.email,
        next,
      });
      router.push(`/verify-email?${qs.toString()}`);
    } catch (err) {
      const { fields, form: message } = splitErrors(err);
      setErrors(fields);
      setFormError(message);
      setBusy(false);
    }
  }

  const loginHref =
    next === "/library" ? "/login" : `/login?next=${encodeURIComponent(next)}`;

  const errorText = (k: Field) =>
    errors[k] && (
      <p id={`${k}-error`} className="mt-1 text-sm text-red-600 dark:text-red-400">
        {errors[k]}
      </p>
    );
  const describedBy = (k: Field, ...extra: string[]) =>
    [...extra, errors[k] ? `${k}-error` : ""].filter(Boolean).join(" ") || undefined;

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
        {formError && (
          <div role="alert">
            <Alert>{formError}</Alert>
          </div>
        )}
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
            required
            aria-invalid={errors.username ? true : undefined}
            aria-describedby={describedBy("username")}
          />
          {errorText("username")}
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
            required
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={describedBy("email", "email-hint")}
          />
          <p id="email-hint" className={`mt-1 text-xs ${muted}`}>
            Required — it&apos;s the only way to reset your password.
          </p>
          {errorText("email")}
        </div>
        <div>
          <label className={label} htmlFor="confirmEmail">
            Confirm email
          </label>
          <input
            id="confirmEmail"
            type="email"
            className={input}
            value={form.confirmEmail}
            onChange={(e) => set("confirmEmail", e.target.value)}
            onPaste={(e) => e.preventDefault()}
            autoComplete="off"
            required
            aria-invalid={errors.confirmEmail ? true : undefined}
            aria-describedby={describedBy("confirmEmail")}
          />
          <p className={`mt-1 text-xs ${muted}`}>
            We&apos;ll email a 6-digit code to confirm this address before you can sign in.
          </p>
          {errorText("confirmEmail")}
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
            required
            minLength={8}
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={describedBy("password", "password-rules")}
          />
          <p id="password-rules" className={`mt-1 text-xs ${muted}`}>
            {PASSWORD_RULES}
          </p>
          {errorText("password")}
        </div>
        <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
          {busy ? <Spinner /> : "Create account"}
        </button>
      </form>
      <p className="mt-4 text-center text-sm text-zinc-500 dark:text-zinc-400">
        Already have an account?{" "}
        <Link href={loginHref} className="font-medium text-zinc-900 underline dark:text-zinc-100">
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
