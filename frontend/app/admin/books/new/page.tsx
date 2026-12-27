"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiError, bulkCreateBooks, getYouTubeInfo, importYouTube } from "@/lib/api";
import type { BulkResult, YouTubeInfo } from "@/lib/types";
import BookForm from "@/components/admin/BookForm";
import { PageHeader } from "@/components/PageKit";
import {
  Alert,
  btnPrimary,
  btnSecondary,
  card,
  input,
  label,
  Spinner,
} from "@/components/ui";

type Tab = "single" | "multiple" | "youtube";

const today = () => new Date().toISOString().slice(0, 10);

/** Turn a DRF error body such as {"price": ["A valid number is required."]}
 *  into readable text: "price: A valid number is required.". */
function describeErrors(errors: unknown): string {
  if (errors == null) return "Unknown error.";
  if (typeof errors === "string") return errors;
  if (Array.isArray(errors)) return errors.map(describeErrors).join(" ");
  if (typeof errors === "object") {
    return Object.entries(errors as Record<string, unknown>)
      .map(([field, value]) => {
        const text = describeErrors(value);
        return field === "non_field_errors" || field === "detail" ? text : `${field}: ${text}`;
      })
      .join("; ");
  }
  return String(errors);
}

/** Readable message for a failed request, including DRF field errors that
 *  ApiError only summarises as "Request failed (400)". */
function apiMessage(err: unknown, fallback: string): string {
  if (!(err instanceof ApiError)) return fallback;
  if (err.status === 400 && Object.keys(err.fieldErrors).length > 0) {
    return describeErrors(err.fieldErrors);
  }
  return err.message || fallback;
}

// ---------------------------------------------------------------------------
// Single
// ---------------------------------------------------------------------------

function SingleTab() {
  const router = useRouter();
  // Bumped after every save: the new key remounts BookForm so book #3 doesn't
  // start with book #2's title/author still filled in.
  const [saves, setSaves] = useState(0);
  const done = saves > 0;
  return (
    <div className="p-6">
      {done && (
        <div className="mb-4">
          <Alert kind="info">Book created. Add another, or view the catalogue.</Alert>
        </div>
      )}
      <BookForm
        key={saves}
        onSaved={() => {
          setSaves((n) => n + 1);
          window.scrollTo({ top: 0, behavior: "smooth" });
          router.refresh();
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Multiple (metadata rows; add media later by editing)
// ---------------------------------------------------------------------------

interface Row {
  title: string;
  author_name: string;
  price: string;
}
const blankRow = (): Row => ({ title: "", author_name: "", price: "" });
const blankRows = () => [blankRow(), blankRow(), blankRow()];

function MultipleTab() {
  const [rows, setRows] = useState<Row[]>(blankRows);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkResult | null>(null);
  // Readable per-row messages, numbered by the rows still on screen.
  const [rowErrors, setRowErrors] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  function setRow(i: number, patch: Partial<Row>) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  async function submit() {
    const filled = rows.filter((r) => r.title.trim());
    const payload = filled
      .map((r) => ({
        title: r.title.trim(),
        author_name: r.author_name.trim() || "Unknown",
        price: r.price.trim() || "0",
        published: today(),
      }));
    if (payload.length === 0) {
      setError("Add at least one row with a title.");
      return;
    }
    setError(null);
    setRowErrors([]);
    setBusy(true);
    try {
      const res = await bulkCreateBooks(payload);
      setResult(res);
      // Drop the rows that were created (a second click must not duplicate
      // them) and keep only the failed ones, so they can be fixed and resent.
      const failed = res.errors.filter((e) => e.index !== undefined && filled[e.index]);
      if (failed.length === 0) {
        setRows(blankRows());
      } else {
        setRows(failed.map((e) => filled[e.index!]));
        setRowErrors(
          failed.map((e, i) => `Row ${i + 1} — ${describeErrors(e.errors ?? e.error)}`)
        );
      }
    } catch (err) {
      setError(apiMessage(err, "Bulk create failed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="p-6">
      <p className="mb-4 text-sm text-zinc-500 dark:text-zinc-400">
        Quickly add several books at once. Upload their PDF / audio / video afterwards
        by editing each book.
      </p>

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {result && (
        <div className="mb-4">
          <Alert kind="info">
            Created {result.created.length} book{result.created.length === 1 ? "" : "s"}.
            {result.errors.length > 0 &&
              ` ${result.errors.length} row(s) had errors — they're still below so you can fix them.`}
          </Alert>
        </div>
      )}

      <div className="space-y-2">
        <div className="hidden grid-cols-[1fr_1fr_120px_40px] gap-2 px-1 text-xs font-medium uppercase text-zinc-500 dark:text-zinc-400 sm:grid">
          <span>Title</span>
          <span>Author</span>
          <span>Price</span>
          <span />
        </div>
        {rows.map((row, i) => (
          <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_120px_40px]">
            <input className={input} placeholder="Title" value={row.title}
              aria-label={`Row ${i + 1} title`}
              onChange={(e) => setRow(i, { title: e.target.value })} />
            <input className={input} placeholder="Author" value={row.author_name}
              aria-label={`Row ${i + 1} author`}
              onChange={(e) => setRow(i, { author_name: e.target.value })} />
            <input className={input} placeholder="0.00" inputMode="decimal" value={row.price}
              aria-label={`Row ${i + 1} price`}
              onChange={(e) => setRow(i, { price: e.target.value })} />
            <button type="button" aria-label={`Remove row ${i + 1}`}
              className="rounded-md border border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-red-600"
              onClick={() => setRows((prev) => prev.filter((_, idx) => idx !== i))}>
              ✕
            </button>
          </div>
        ))}
      </div>

      <div className="mt-4 flex gap-2">
        <button type="button" className={btnSecondary}
          onClick={() => setRows((prev) => [...prev, blankRow()])}>
          + Add row
        </button>
        <button type="button" className={btnPrimary} onClick={submit} disabled={busy}>
          {busy ? <Spinner /> : `Create ${rows.filter((r) => r.title.trim()).length || ""} books`}
        </button>
      </div>

      {rowErrors.length > 0 && (
        <ul className="mt-4 space-y-1 text-xs text-red-600 dark:text-red-400">
          {rowErrors.map((msg, i) => (
            <li key={i}>{msg}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// YouTube
// ---------------------------------------------------------------------------

interface Preview {
  url: string;
  info?: YouTubeInfo;
  error?: string;
}

function YouTubeTab() {
  const [text, setText] = useState("");
  // No default: a pre-filled "0" imported every video free for everyone.
  // The admin has to choose a price.
  const [price, setPrice] = useState("");
  const [isPublished, setIsPublished] = useState(true);
  const [previews, setPreviews] = useState<Preview[] | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const urls = () =>
    text.split("\n").map((l) => l.trim()).filter(Boolean);
  const hasUrls = text.trim() !== "";
  const priceSet = price.trim() !== "";
  const isFree = priceSet && Number(price) === 0;

  async function preview() {
    const list = urls();
    if (list.length === 0) {
      setError("Paste at least one YouTube link.");
      return;
    }
    setError(null);
    setResult(null);
    setPreviewing(true);
    const results = await Promise.all(
      list.map(async (url): Promise<Preview> => {
        try {
          return { url, info: await getYouTubeInfo(url) };
        } catch (e) {
          return { url, error: e instanceof Error ? e.message : "Invalid link" };
        }
      })
    );
    setPreviews(results);
    setPreviewing(false);
  }

  async function doImport() {
    const list = urls();
    if (list.length === 0) return;
    if (!priceSet) {
      setError("Set a price for the imported videos (0 makes them free).");
      return;
    }
    setImporting(true);
    setError(null);
    try {
      const res = await importYouTube(list, price.trim(), isPublished);
      setResult(res);
      if (res.created.length > 0) {
        setText("");
        setPreviews(null);
      }
    } catch (err) {
      setError(apiMessage(err, "Import failed."));
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="p-6">
      <p className="mb-4 text-sm text-zinc-500 dark:text-zinc-400">
        Paste one or more YouTube links (one per line). We fetch the title, channel,
        and thumbnail automatically and add each as a watchable book.
      </p>

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {result && (
        <div className="mb-4">
          <Alert kind="info">
            Imported {result.created.length} video{result.created.length === 1 ? "" : "s"}.
            {result.errors.length > 0 && ` ${result.errors.length} failed.`}
          </Alert>
        </div>
      )}

      <label className="sr-only" htmlFor="yt-urls">YouTube links, one per line</label>
      <textarea
        id="yt-urls"
        className={`${input} min-h-28 font-mono text-xs`}
        placeholder={"https://youtu.be/dQw4w9WgXcQ\nhttps://www.youtube.com/watch?v=…"}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />

      <div className="mt-3 flex flex-wrap items-end gap-4">
        <div>
          <label className={label} htmlFor="yt-price">Price for each (₹ INR) *</label>
          <input id="yt-price" className={`${input} w-32`} value={price} inputMode="decimal"
            required placeholder="e.g. 199"
            aria-describedby={isFree ? "yt-price-free" : undefined}
            onChange={(e) => setPrice(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input type="checkbox" checked={isPublished}
            onChange={(e) => setIsPublished(e.target.checked)} />
          Publish immediately
        </label>
        <div className="ml-auto flex gap-2">
          <button type="button" className={btnSecondary} onClick={preview}
            disabled={previewing || !hasUrls}>
            {previewing ? <Spinner /> : "Preview"}
          </button>
          <button type="button" className={btnPrimary} onClick={doImport}
            disabled={importing || !hasUrls || !priceSet}
            title={hasUrls && !priceSet ? "Set a price first" : undefined}>
            {importing ? <Spinner /> : `Import ${urls().length || ""}`}
          </button>
        </div>
      </div>

      {isFree && (
        <p id="yt-price-free" className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-400">
          ⚠ ₹0 makes the video free for everyone.
        </p>
      )}

      {previews && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {previews.map((p, i) => (
            <div key={i} style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}
              className="anim-fade-up flex gap-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
              {p.info ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.info.thumbnail_url} alt="" width={96} height={56} loading="lazy" decoding="async"
                    className="h-14 w-24 shrink-0 rounded object-cover" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">{p.info.title}</p>
                    <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{p.info.author_name}</p>
                  </div>
                </>
              ) : (
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-red-600">⚠ {p.error}</p>
                  <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{p.url}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

export default function AddBooksPage() {
  const [tab, setTab] = useState<Tab>("single");

  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: "single", label: "Single book", icon: "📖" },
    { key: "multiple", label: "Multiple", icon: "🗂️" },
    { key: "youtube", label: "From YouTube", icon: "▶️" },
  ];

  return (
    <div className="max-w-3xl">
      <Link
        href="/admin/books"
        className="anim-fade-up inline-block text-sm text-zinc-500 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
      >
        ← Back to books
      </Link>
      <PageHeader title="Add books" className="mt-1 !mb-4" />

      {/* The tab switcher is the card's header, so tabs and form read as one block. */}
      <div
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up overflow-hidden transition-shadow duration-300 hover:shadow-md`}
      >
      <div className="border-b border-zinc-100 p-3 dark:border-zinc-800">
      <div className="inline-flex flex-wrap rounded-lg bg-zinc-100 p-1 dark:bg-zinc-950">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${
              tab === t.key
                ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-sm"
                : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
            }`}
          >
            <span className="mr-1.5">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </div>
      </div>

      <div key={tab} className="anim-fade-up">
        {tab === "single" && <SingleTab />}
        {tab === "multiple" && <MultipleTab />}
        {tab === "youtube" && <YouTubeTab />}
      </div>
      </div>
    </div>
  );
}
