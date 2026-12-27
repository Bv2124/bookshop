"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import { safeNext } from "@/lib/navigation";
import { isValidEmail, passwordChecks, usernameProblem } from "@/lib/validation";
import PasswordRules from "@/components/PasswordRules";
import GoogleSignIn from "@/components/GoogleSignIn";
import { AuthCard, proseLink } from "@/components/PageShell";
import { Alert, btnCta, input, label, muted, Spinner } from "@/components/ui";
import PasswordInput from "@/components/PasswordInput";

type Field = "username" | "email" | "password";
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

function RegisterForm() {
  const { register, loginWithGoogle } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  // Honour ?next= like the login page, but only for same-origin paths (FE-6).
  const next = safeNext(params.get("next"));

  const [form, setForm] = useState({ username: "", email: "", password: "" });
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
    const badName = usernameProblem(form.username);
    if (badName) {
      setErrors({ username: badName });
      return;
    }
    if (!isValidEmail(form.email)) {
      setErrors({ email: "Enter a valid email address, like name@example.com." });
      return;
    }
    if (passwordChecks(form.password, form).some((c) => !c.ok)) {
      setErrors({ password: "Your password doesn't meet all the rules below yet." });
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

  async function onGoogle(credential: string) {
    setFormError(null);
    await loginWithGoogle(credential);
    router.push(next);
    router.refresh();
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
    <AuthCard
      brand
      title="Create your account"
      footer={
        <>
          Already have an account?{" "}
          <Link href={loginHref} className={proseLink}>
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {formError && (
          <div role="alert" className="anim-fade-up">
            <Alert>{formError}</Alert>
          </div>
        )}
        <GoogleSignIn onCredential={onGoogle} onError={setFormError} disabled={busy} />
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
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={150}
            required
            aria-invalid={errors.username || usernameProblem(form.username) ? true : undefined}
            aria-describedby={describedBy("username", "username-hint")}
          />
          <p
            id="username-hint"
            className={`mt-1 text-xs ${
              usernameProblem(form.username) && !errors.username ? "text-amber-700 dark:text-amber-400" : muted
            }`}
          >
            {usernameProblem(form.username) ??
              "Letters, numbers and @ . + - _ — no spaces. You can also log in with your email."}
          </p>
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
            We&apos;ll email a 6-digit code to confirm it, and it&apos;s the only way to reset your password.
          </p>
          {errorText("email")}
        </div>
        <div>
          <label className={label} htmlFor="password">
            Password
          </label>
          <PasswordInput
            id="password"
            className={input}
            value={form.password}
            onChange={(e) => set("password", e.target.value)}
            autoComplete="new-password"
            required
            minLength={8}
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={describedBy("password", "password-rules")}
          />
          <PasswordRules
            id="password-rules"
            password={form.password}
            username={form.username}
            email={form.email}
          />
          {errorText("password")}
        </div>
        <button type="submit" className={`${btnCta} w-full`} disabled={busy}>
          {busy ? <Spinner /> : "Create account"}
        </button>
      </form>
    </AuthCard>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <RegisterForm />
    </Suspense>
  );
}
