"use client";

import { useState } from "react";
import { sendTestEmail } from "@/lib/api";
import { friendlyError } from "@/lib/errors";
import type { SystemStatus } from "@/lib/types";
import { DashCard } from "@/components/PageKit";
import { Alert, Badge, btnPrimary, input, label, muted, Spinner } from "@/components/ui";

/** Email setup: what the server is configured with (no secrets) and a real test send. */
export default function EmailPanel({ status, index = 0 }: { status: SystemStatus; index?: number }) {
  const { email } = status;
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const res = await sendTestEmail(status.can_email_anyone ? to.trim() || undefined : undefined);
      setResult(
        res.ok
          ? { ok: true, text: `Sent to ${res.to}. Check that inbox (and spam) in a minute.` }
          : { ok: false, text: res.detail ?? "The email could not be sent." }
      );
    } catch (err) {
      setResult({ ok: false, text: friendlyError(err, "Couldn't send the test email.") });
    } finally {
      setBusy(false);
    }
  }

  const rows: [string, React.ReactNode][] = [
    [
      "Mode",
      email.mode === "smtp" ? (
        <Badge tone="green">SMTP (real email)</Badge>
      ) : email.mode === "brevo" ? (
        <Badge tone="green">Brevo API (real email)</Badge>
      ) : (
        <Badge tone="amber">Console (log only)</Badge>
      ),
    ],
    ...(email.mode === "brevo"
      ? ([
          ["Service", email.host],
          ["API key", email.has_password ? <Badge tone="green">Set</Badge> : <Badge tone="red">Missing</Badge>],
        ] as [string, React.ReactNode][])
      : []),
    ...(email.mode === "smtp"
      ? ([
          ["Server", `${email.host}:${email.port}`],
          ["Encryption", email.use_ssl ? "SSL" : email.use_tls ? "STARTTLS" : "None"],
          ["Login user", email.user || "—"],
          ["Password", email.has_password ? <Badge tone="green">Set</Badge> : <Badge tone="red">Missing</Badge>],
        ] as [string, React.ReactNode][])
      : []),
    ["From address", email.from_address || "—"],
  ];

  return (
    <DashCard title="Email" id="email-setup" index={index}>
      <p className={`-mt-2 mb-4 text-sm ${muted}`}>
        Sends verification codes, password resets, receipts and publisher notices.
      </p>

      <dl className="mb-5 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[9rem_1fr]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className={muted}>{k}</dt>
            <dd className="break-all font-medium text-zinc-900 dark:text-zinc-100">{v}</dd>
          </div>
        ))}
      </dl>

      <form onSubmit={send} className="space-y-3">
        {status.can_email_anyone ? (
          <div>
            <label htmlFor="test-to" className={label}>Send a test email to</label>
            <input
              id="test-to"
              type="email"
              className={input}
              placeholder={status.own_email || "name@example.com"}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
        ) : (
          <p className={`text-sm ${muted}`}>
            The test goes to your own address{status.own_email ? <> (<strong>{status.own_email}</strong>)</> : null}.
          </p>
        )}
        <button type="submit" className={btnPrimary} disabled={busy || (!status.can_email_anyone && !status.own_email)}>
          {busy ? <Spinner /> : "Send test email"}
        </button>
      </form>

      {result && (
        <div className="anim-fade-up mt-3" role="status">
          {result.ok ? <Alert kind="info">{result.text}</Alert> : <Alert>{result.text}</Alert>}
        </div>
      )}

      <details className="mt-5 text-sm">
        <summary className="cursor-pointer font-medium text-zinc-800 dark:text-zinc-200">How to change email settings</summary>
        <div className={`mt-2 space-y-2 ${muted}`}>
          <p>
            Passwords are never stored in the database or shown here. Set these in the server&apos;s
            environment (<code>.env</code> locally, or your host&apos;s dashboard), then restart the server:
          </p>
          <pre className="overflow-x-auto rounded-md bg-zinc-100 p-3 text-xs text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">{`DJANGO_EMAIL_HOST=smtp.gmail.com
DJANGO_EMAIL_PORT=587
DJANGO_EMAIL_USE_TLS=True
DJANGO_EMAIL_HOST_USER=you@gmail.com
DJANGO_EMAIL_HOST_PASSWORD=<16-letter app password>
DJANGO_DEFAULT_FROM_EMAIL=Vaasi <you@gmail.com>`}</pre>
          <p>For Gmail, turn on 2-Step Verification and create an app password at myaccount.google.com/apppasswords.</p>
        </div>
      </details>
    </DashCard>
  );
}
