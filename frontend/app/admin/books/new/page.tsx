"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiError, bulkCreateBooks, getYouTubeInfo, importYouTube } from "@/lib/api";
import type { Book, BulkResult, YouTubeInfo } from "@/lib/types";
import { normalisePrice } from "@/lib/upload";
import BookForm from "@/components/admin/BookForm";
import { IconX } from "@/components/admin/icons";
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
  const [last, setLast] = useState<Book | null>(null);
  return (
    <div className="p-6">
      {last && (
        // A proper finish moment with the next steps one click away (Peak-end).
        <div role="status" className="anim-pop mb-5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm dark:border-emerald-900/60 dark:bg-emerald-950/30">
          <p className="font-semibold text-emerald-800 dark:text-emerald-300">
            &ldquo;{last.title}&rdquo; created{last.is_published ? " and live in the store" : " as a draft"}.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link href={`/books/${last.id}`} target="_blank" className={btnSecondary}>View</Link>
            <Link href={`/admin/books/${last.id}/edit`} className={btnSecondary}>Edit</Link>
            <a href="#title" className={btnSecondary}
              onClick={(e) => { e.preventDefault(); document.getElementById("title")?.focus(); }}>
              Add another
            </a>
          </div>
        </div>
      )}
      <BookForm
        key={saves}
        onSaved={(saved) => {
          setLast(saved);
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

/** Per-row problems found before sending (Postel: forgiving, but never silently ₹0). */
interface RowProblem {
  title?: string;
  author?: string;
  price?: string;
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
  const [priceAll, setPriceAll] = useState("");
  const [problems, setProblems] = useState<RowProblem[]>([]);

  function setRow(i: number, patch: Partial<Row>) {
    setProblems((prev) => prev.map((p, idx) => (idx === i ? {} : p)));
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  /** The price a row will be sent with: its own, or the "price for all" default. */
  const rowPrice = (r: Row) => normalisePrice(r.price) || normalisePrice(priceAll);

  function check(filled: Row[]): RowProblem[] {
    return filled.map((r) => {
      const p: RowProblem = {};
      if (!r.author_name.trim()) p.author = "Add the author (or type Unknown).";
      const price = rowPrice(r);
      if (!price) p.price = "Set a price here or in “Price for all”.";
      else if (!/^\d+(\.\d{1,2})?$/.test(price)) p.price = "Write the price as a number, e.g. 199.";
      return p;
    });
  }

  async function submit() {
    const filled = rows.filter((r) => r.title.trim());
    if (filled.length === 0) {
      setError("Add at least one row with a title.");
      return;
    }
    const found = check(filled);
    // Problems are shown against the rows on screen, so map back to their indexes.
    const byRow: RowProblem[] = rows.map((r) => {
      const i = filled.indexOf(r);
      return i === -1 ? {} : found[i];
    });
    setProblems(byRow);
    if (found.some((p) => Object.keys(p).length > 0)) {
      setError("Some rows need a price or an author before they can be created.");
      return;
    }
    const free = filled.filter((r) => Number(rowPrice(r)) === 0);
    if (
      free.length > 0 &&
      !window.confirm(
        `${free.length} book${free.length === 1 ? " is" : "s are"} priced ₹0 and will be free for everyone:\n\n` +
          free.map((r) => `• ${r.title.trim()}`).join("\n") +
          "\n\nCreate anyway?"
      )
    ) {
      return;
    }
    const payload = filled.map((r) => ({
      title: r.title.trim(),
      author_name: r.author_name.trim(),
      price: rowPrice(r),
      published: today(),
    }));
    setError(null);
    setRowErrors([]);
    setBusy(true);
    try {
      const res = await bulkCreateBooks(payload);
      setResult(res);
      // Drop the rows that were created (a second click must not duplicate
      // them) and keep only the failed ones, so they can be fixed and resent.
      const failed = res.errors.filter((e) => e.index !== undefined && filled[e.index]);
      setProblems([]);
      if (failed.length === 0) {
        setRows(blankRows());
      } else {
        setRows(failed.map((e) => filled[e.index!]));
        setRowErrors(
          failed.map((e, i) => `Row ${i + 1}: ${describeErrors(e.errors ?? e.error)}`)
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
            {result.created.length > 0 && (
              <>
                {" "}Next, add each book&apos;s cover and files:
                <ul className="mt-2 flex flex-wrap gap-2">
                  {result.created.map((b) => (
                    <li key={b.id}>
                      <Link href={`/admin/books/${b.id}/edit`} className="font-medium underline">
                        {b.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Alert>
        </div>
      )}

      <div className="mb-4 max-w-xs">
        <label className={label} htmlFor="price-all">Price for all (₹ INR)</label>
        <input id="price-all" className={input} value={priceAll} inputMode="decimal" placeholder="e.g. 199"
          aria-describedby="price-all-hint"
          onChange={(e) => setPriceAll(e.target.value)} onBlur={() => setPriceAll(normalisePrice(priceAll))} />
        <p id="price-all-hint" className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Used for rows with no price of their own. A blank price is never treated as free.
        </p>
      </div>

      <div className="space-y-2">
        <div className="hidden grid-cols-[1fr_1fr_120px_44px] gap-2 px-1 text-xs font-medium uppercase text-zinc-500 dark:text-zinc-400 sm:grid">
          <span>Title *</span>
          <span>Author *</span>
          <span>Price *</span>
          <span />
        </div>
        {rows.map((row, i) => {
          const pr = problems[i] ?? {};
          const free = row.title.trim() !== "" && rowPrice(row) !== "" && Number(rowPrice(row)) === 0;
          return (
            <div key={i}>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_120px_44px]">
                <input className={input} placeholder="Title" value={row.title}
                  aria-label={`Row ${i + 1} title`}
                  onChange={(e) => setRow(i, { title: e.target.value })} />
                <input className={`${input} ${pr.author ? "!border-red-500" : ""}`} placeholder="Author" value={row.author_name}
                  aria-label={`Row ${i + 1} author`} aria-invalid={pr.author ? true : undefined}
                  aria-describedby={pr.author || pr.price ? `row-${i}-problem` : undefined}
                  onChange={(e) => setRow(i, { author_name: e.target.value })} />
                <input className={`${input} ${pr.price ? "!border-red-500" : ""}`}
                  placeholder={normalisePrice(priceAll) ? `${normalisePrice(priceAll)} (all)` : "199"}
                  inputMode="decimal" value={row.price}
                  aria-label={`Row ${i + 1} price`} aria-invalid={pr.price ? true : undefined}
                  aria-describedby={pr.author || pr.price ? `row-${i}-problem` : undefined}
                  onChange={(e) => setRow(i, { price: e.target.value })}
                  onBlur={() => setRow(i, { price: normalisePrice(row.price) })} />
                <button type="button" aria-label={`Remove row ${i + 1}`}
                  className="inline-flex min-h-11 items-center justify-center rounded-md border border-zinc-200 text-zinc-500 hover:bg-zinc-100 hover:text-red-600 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 sm:min-h-9"
                  onClick={() => {
                    setRows((prev) => prev.filter((_, idx) => idx !== i));
                    setProblems((prev) => prev.filter((_, idx) => idx !== i));
                  }}>
                  <IconX />
                </button>
              </div>
              {(pr.author || pr.price) && (
                <p id={`row-${i}-problem`} className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">
                  Row {i + 1}: {[pr.author, pr.price].filter(Boolean).join(" ")}
                </p>
              )}
              {free && !pr.price && (
                <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">Row {i + 1}: ₹0 makes this book free for everyone.</p>
              )}
            </div>
          );
        })}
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
  const cleanPrice = normalisePrice(price);
  const priceSet = cleanPrice !== "";
  const isFree = priceSet && Number(cleanPrice) === 0;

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
      const res = await importYouTube(list, cleanPrice, isPublished);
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
            onChange={(e) => setPrice(e.target.value)} onBlur={() => setPrice(cleanPrice)} />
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
          ₹0 makes the video free for everyone.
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
                  <p className="truncate text-sm font-medium text-red-600 dark:text-red-400">{p.error}</p>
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

  const tabs: { key: Tab; label: string }[] = [
    { key: "single", label: "Single book" },
    { key: "multiple", label: "Several at once" },
    { key: "youtube", label: "From YouTube" },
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
        className={`${card} anim-fade-up`}
      >
      <div className="border-b border-zinc-100 p-3 dark:border-zinc-800">
      <div className="inline-flex flex-wrap rounded-lg bg-zinc-100 p-1 dark:bg-zinc-950">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`min-h-11 rounded-md px-4 py-1.5 text-sm font-medium sm:min-h-9 transition-colors ${
              tab === t.key
                ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-sm"
                : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
            }`}
          >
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
