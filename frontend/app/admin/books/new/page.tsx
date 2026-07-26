"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { bulkCreateBooks, getYouTubeInfo, importYouTube } from "@/lib/api";
import type { BulkResult, YouTubeInfo } from "@/lib/types";
import BookForm from "@/components/admin/BookForm";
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

// ---------------------------------------------------------------------------
// Single
// ---------------------------------------------------------------------------

function SingleTab() {
  const router = useRouter();
  const [done, setDone] = useState(false);
  return (
    <div className={`${card} p-6`}>
      {done && (
        <div className="mb-4">
          <Alert kind="info">Book created. Add another, or view the catalogue.</Alert>
        </div>
      )}
      <BookForm
        // Remount after each save so the form resets cleanly.
        key={done ? "after" : "before"}
        onSaved={() => {
          setDone(true);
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

function MultipleTab() {
  const [rows, setRows] = useState<Row[]>([blankRow(), blankRow(), blankRow()]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  function setRow(i: number, patch: Partial<Row>) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  async function submit() {
    const payload = rows
      .filter((r) => r.title.trim())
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
    setBusy(true);
    try {
      setResult(await bulkCreateBooks(payload));
    } catch {
      setError("Bulk create failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`${card} p-6`}>
      <p className="mb-4 text-sm text-zinc-500 dark:text-zinc-400">
        Quickly add several books at once. Upload their PDF / audio / video afterwards
        by editing each book.
      </p>

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {result && (
        <div className="mb-4">
          <Alert kind="info">
            Created {result.created.length} book{result.created.length === 1 ? "" : "s"}.
            {result.errors.length > 0 && ` ${result.errors.length} row(s) had errors.`}
          </Alert>
        </div>
      )}

      <div className="space-y-2">
        <div className="hidden grid-cols-[1fr_1fr_120px_40px] gap-2 px-1 text-xs font-medium uppercase text-zinc-400 sm:grid">
          <span>Title</span>
          <span>Author</span>
          <span>Price</span>
          <span />
        </div>
        {rows.map((row, i) => (
          <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_120px_40px]">
            <input className={input} placeholder="Title" value={row.title}
              onChange={(e) => setRow(i, { title: e.target.value })} />
            <input className={input} placeholder="Author" value={row.author_name}
              onChange={(e) => setRow(i, { author_name: e.target.value })} />
            <input className={input} placeholder="0.00" inputMode="decimal" value={row.price}
              onChange={(e) => setRow(i, { price: e.target.value })} />
            <button type="button" aria-label="Remove row"
              className="rounded-md border border-zinc-200 dark:border-zinc-800 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-red-600"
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

      {result && result.errors.length > 0 && (
        <ul className="mt-4 space-y-1 text-xs text-red-600">
          {result.errors.map((e, i) => (
            <li key={i}>Row {(e.index ?? 0) + 1}: {JSON.stringify(e.errors ?? e.error)}</li>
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
  const [price, setPrice] = useState("0");
  const [isPublished, setIsPublished] = useState(true);
  const [previews, setPreviews] = useState<Preview[] | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const urls = () =>
    text.split("\n").map((l) => l.trim()).filter(Boolean);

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
    setImporting(true);
    setError(null);
    try {
      const res = await importYouTube(list, price || "0", isPublished);
      setResult(res);
      if (res.created.length > 0) {
        setText("");
        setPreviews(null);
      }
    } catch {
      setError("Import failed.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className={`${card} p-6`}>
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

      <textarea
        className={`${input} min-h-28 font-mono text-xs`}
        placeholder={"https://youtu.be/dQw4w9WgXcQ\nhttps://www.youtube.com/watch?v=…"}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />

      <div className="mt-3 flex flex-wrap items-end gap-4">
        <div>
          <label className={label} htmlFor="yt-price">Price for each (₹ INR)</label>
          <input id="yt-price" className={`${input} w-32`} value={price} inputMode="decimal"
            onChange={(e) => setPrice(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input type="checkbox" checked={isPublished}
            onChange={(e) => setIsPublished(e.target.checked)} />
          Publish immediately
        </label>
        <div className="ml-auto flex gap-2">
          <button type="button" className={btnSecondary} onClick={preview} disabled={previewing}>
            {previewing ? <Spinner /> : "Preview"}
          </button>
          <button type="button" className={btnPrimary} onClick={doImport} disabled={importing}>
            {importing ? <Spinner /> : `Import ${urls().length || ""}`}
          </button>
        </div>
      </div>

      {previews && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {previews.map((p, i) => (
            <div key={i} className="flex gap-3 rounded-lg border border-zinc-200 dark:border-zinc-800 p-3">
              {p.info ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.info.thumbnail_url} alt=""
                    className="h-14 w-24 shrink-0 rounded object-cover" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">{p.info.title}</p>
                    <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{p.info.author_name}</p>
                  </div>
                </>
              ) : (
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-red-600">⚠ {p.error}</p>
                  <p className="truncate text-xs text-zinc-400">{p.url}</p>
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
      <div className="mb-5">
        <Link href="/admin/books" className="text-sm text-zinc-500 dark:text-zinc-400 hover:text-zinc-900">
          ← Back to books
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-zinc-900 dark:text-zinc-100">Add books</h1>
      </div>

      <div className="mb-5 inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${
              tab === t.key
                ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-sm"
                : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-900"
            }`}
          >
            <span className="mr-1.5">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "single" && <SingleTab />}
      {tab === "multiple" && <MultipleTab />}
      {tab === "youtube" && <YouTubeTab />}
    </div>
  );
}
