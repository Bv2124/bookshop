"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, listBooks } from "@/lib/api";
import type { Book, Collection } from "@/lib/types";
import { toast } from "@/lib/toast";
import { hasFiles, normalisePrice, UploadCancelled, uploadCollection } from "@/lib/upload";
import { isYouTube } from "@/lib/youtube";
import BookCover from "@/components/BookCover";
import {
  Alert,
  btnPrimary,
  input,
  label,
  Spinner,
} from "@/components/ui";
import { FieldError, FileField, fileProgress, RequiredNote, scrollToFirstError, StickySaveBar } from "./FormKit";
import { IconDown, IconUp, IconX } from "./icons";
import { useUnsavedChanges } from "./useUnsavedChanges";
import { useUpload } from "./useUpload";

/** ApiError only summarises a 400 as "Request failed (400)"; spell out the
 *  field errors (e.g. "book_ids: Unknown book id(s): 9") instead. */
function describeApiError(err: ApiError): string {
  const fields = Object.entries(err.fieldErrors).filter(([k]) => k !== "detail");
  if (err.status !== 400 || fields.length === 0) return err.message;
  return fields
    .map(([k, msgs]) => (k === "non_field_errors" ? msgs.join(" ") : `${k}: ${msgs.join(" ")}`))
    .join("; ");
}

export default function CollectionForm({
  collection,
  onSaved,
}: {
  collection?: Collection;
  onSaved: (saved: Collection) => void;
}) {
  const editing = Boolean(collection);

  const [title, setTitle] = useState(collection?.title ?? "");
  const [tagline, setTagline] = useState(collection?.tagline ?? "");
  const [description, setDescription] = useState(collection?.description ?? "");
  const [price, setPrice] = useState(collection?.price ?? "0");
  const [isOpen, setIsOpen] = useState(collection?.is_open ?? false);
  const [isPublished, setIsPublished] = useState(collection?.is_published ?? true);
  const [isFeatured, setIsFeatured] = useState(collection?.is_featured ?? false);
  const [promoVideoUrl, setPromoVideoUrl] = useState(collection?.promo_video_url ?? "");

  const [selected, setSelected] = useState<Book[]>(collection?.books ?? []);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Book[]>([]);
  const [searching, setSearching] = useState(false);

  // Drag-to-reorder state for the selected-books list.
  // dragIndex = the row being dragged; insertAt = the gap (0..length) where the
  // dragged item(s) will land; picked = ids selected for multi-row drag.
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [insertAt, setInsertAt] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [filesChosen, setFilesChosen] = useState<Record<string, boolean>>({});
  const [sending, setSending] = useState<{ key: string; size: number }[]>([]);
  const upload = useUpload();
  const formRef = useRef<HTMLFormElement>(null);

  // Unsaved-changes guard: compare against what the form opened with.
  const snapshot = JSON.stringify([
    title, tagline, description, price, isOpen, isPublished, isFeatured, promoVideoUrl,
    selected.map((b) => b.id),
  ]);
  const [initial] = useState(snapshot);
  const dirty = (snapshot !== initial || Object.values(filesChosen).some(Boolean)) && !busy;
  useUnsavedChanges(dirty || busy);

  const coverRef = useRef<HTMLInputElement>(null);
  const promoImageRef = useRef<HTMLInputElement>(null);
  const promoAudioRef = useRef<HTMLInputElement>(null);

  // Debounced book search. Depends on `query` ONLY — reordering or removing
  // selected books must not refire the network call. Already-selected books are
  // filtered out at render time (see `visibleResults`) instead.
  useEffect(() => {
    let current = true;
    const q = query.trim();
    const t = setTimeout(() => {
      if (!q) {
        setResults([]);
        return;
      }
      setSearching(true);
      listBooks({ search: q, page: 1 })
        .then((res) => {
          if (current) setResults(res.results);
        })
        .catch(() => {
          if (current) setResults([]);
        })
        .finally(() => {
          if (current) setSearching(false);
        });
    }, 300);
    return () => {
      current = false; // the query changed: this answer is out of date
      clearTimeout(t);
    };
  }, [query]);

  function add(book: Book) {
    setSelected((prev) => [...prev, book]);
  }
  function removeAt(i: number) {
    const removed = selected[i];
    setSelected((prev) => prev.filter((_, idx) => idx !== i));
    if (removed) discard(removed.id);
  }
  function move(i: number, dir: -1 | 1) {
    setSelected((prev) => {
      const next = [...prev];
      const j = i + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  // ---- Multi-select -------------------------------------------------------
  function togglePick(id: number) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function discard(id: number) {
    setPicked((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }
  function clearPicked() {
    setPicked(new Set());
  }
  function removePicked() {
    setSelected((prev) => prev.filter((b) => !picked.has(b.id)));
    clearPicked();
  }

  // ---- Drag-to-reorder (supports moving a whole multi-selection) ----------
  /** Which rows move when the drag starts on row `dragIndex`: the whole picked
   *  set if the dragged row is part of it, otherwise just that one row. */
  function movingIds(): Set<number> {
    if (dragIndex === null) return new Set();
    const draggedId = selected[dragIndex]?.id;
    if (draggedId === undefined) return new Set();
    if (picked.has(draggedId)) return picked;
    return new Set([draggedId]);
  }
  function isMoving(i: number): boolean {
    const b = selected[i];
    return b !== undefined && movingIds().has(b.id);
  }
  function applyDrop(gap: number) {
    setSelected((prev) => {
      if (dragIndex === null) return prev;
      const ids = movingIds();
      const moving = prev.filter((b) => ids.has(b.id)); // keeps relative order
      const remaining = prev.filter((b) => !ids.has(b.id));
      // Translate the full-array gap into remaining-array coordinates by
      // counting how many non-moving items sit before it.
      const before = prev.slice(0, gap).filter((b) => !ids.has(b.id)).length;
      remaining.splice(before, 0, ...moving);
      return remaining;
    });
  }
  function endDrag() {
    setDragIndex(null);
    setInsertAt(null);
  }
  function rowClass(i: number): string {
    const b = selected[i];
    if (dragIndex !== null && isMoving(i)) return "border-zinc-300 dark:border-zinc-700 opacity-40";
    if (b && picked.has(b.id)) return "border-emerald-300 bg-emerald-50/40 dark:border-emerald-800 dark:bg-emerald-950/30";
    return "border-zinc-200 dark:border-zinc-800";
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setFieldErrors({});
    const cleanPrice = normalisePrice(price) || "0";
    const errs: Record<string, string[]> = {};
    if (!title.trim()) errs.title = ["Give the collection a title."];
    if (!/^\d+(\.\d{1,2})?$/.test(cleanPrice)) errs.price = ["Write the price as a number, e.g. 499 (0 = not sold as a bundle)."];
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      setError("Please fix the highlighted fields.");
      scrollToFirstError(formRef.current);
      return;
    }
    setPrice(cleanPrice);

    const form = new FormData();
    form.append("title", title.trim());
    form.append("tagline", tagline);
    form.append("description", description);
    form.append("price", cleanPrice);
    form.append("is_open", String(isOpen));
    form.append("is_published", String(isPublished));
    form.append("is_featured", String(isFeatured));
    form.append("promo_video_url", promoVideoUrl.trim());
    selected.forEach((b) => form.append("book_ids", String(b.id)));
    // Multipart can't express an empty list: with no book_ids key the API
    // leaves the books unchanged. "" is the agreed "clear them all" sentinel.
    if (selected.length === 0) form.append("book_ids", "");
    const list: { key: string; size: number }[] = [];
    for (const [key, ref] of [
      ["cover_image", coverRef],
      ["promo_image", promoImageRef],
      ["promo_audio", promoAudioRef],
    ] as const) {
      const file = ref.current?.files?.[0];
      if (file) {
        form.append(key, file);
        list.push({ key, size: file.size });
      }
    }
    setSending(list);
    setBusy(true);

    try {
      const saved = await upload.run((opts) =>
        uploadCollection(form, editing ? collection!.slug : undefined, hasFiles(form) ? opts : { signal: opts.signal })
      );
      setFilesChosen({});
      onSaved(saved);
    } catch (err) {
      if (err instanceof UploadCancelled) {
        toast("Upload cancelled. Nothing was saved.");
      } else {
        if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
        setError(err instanceof ApiError ? describeApiError(err) : "Couldn't save the collection.");
        scrollToFirstError(formRef.current);
      }
    } finally {
      setBusy(false);
    }
  }

  const perFile = fileProgress(sending, upload.progress);
  const uploading = busy && upload.progress !== null && sending.length > 0;

  // Hide already-selected books from the search results (done here rather than
  // by refetching when `selected` changes).
  const chosenIds = new Set(selected.map((b) => b.id));
  const visibleResults = results.filter((b) => !chosenIds.has(b.id));

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-5">
      {error && (
        <div data-form-alert="" tabIndex={-1} className="outline-none">
          <Alert>{error}</Alert>
        </div>
      )}
      <RequiredNote />

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2" data-field="">
          <label className={label} htmlFor="c-title">Title *</label>
          <input id="c-title" className={input} value={title} required aria-invalid={fieldErrors.title ? true : undefined}
            placeholder="e.g. 1 Year MBA" onChange={(e) => setTitle(e.target.value)} />
          <FieldError messages={fieldErrors.title} />
        </div>
        <div className="sm:col-span-2">
          <label className={label} htmlFor="c-tag">Tagline</label>
          <input id="c-tag" className={input} value={tagline}
            placeholder="One punchy line for the brochure" onChange={(e) => setTagline(e.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <label className={label} htmlFor="c-desc">Description</label>
          <textarea id="c-desc" className={`${input} min-h-20`} value={description}
            onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div data-field="">
          <label className={label} htmlFor="c-price">Bundle price (₹ INR)</label>
          <input id="c-price" className={input} value={price} inputMode="decimal" aria-describedby="c-price-hint"
            aria-invalid={fieldErrors.price ? true : undefined}
            placeholder="0 = not sold as a bundle" onChange={(e) => setPrice(e.target.value)}
            onBlur={() => setPrice(normalisePrice(price))} />
          <p id="c-price-hint" className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">0 means readers buy the books one by one.</p>
          <FieldError messages={fieldErrors.price} />
        </div>
      </div>

      <div className="flex flex-wrap gap-5">
        <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300 sm:min-h-0">
          <input type="checkbox" checked={isOpen} onChange={(e) => setIsOpen(e.target.checked)} />
          Open / free (all books readable without buying)
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300 sm:min-h-0">
          <input type="checkbox" checked={isPublished} onChange={(e) => setIsPublished(e.target.checked)} />
          Published
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300 sm:min-h-0">
          <input type="checkbox" checked={isFeatured} onChange={(e) => setIsFeatured(e.target.checked)} />
          Feature on home brochure
        </label>
      </div>

      {/* Brochure media */}
      <fieldset className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-4 transition-colors duration-300 focus-within:border-zinc-400 dark:focus-within:border-zinc-600">
        <legend className="px-1 text-sm font-semibold text-zinc-700 dark:text-zinc-300">Brochure media</legend>
        <p className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">
          Used on the home-screen carousel. Provide any of: cover, banner image,
          video (YouTube/CDN), or a short promo audio clip.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FileField id="c-cover" text="Cover" accept="image/*" inputRef={coverRef}
            alreadyHas={Boolean(collection?.cover_image)} error={fieldErrors.cover_image}
            progress={uploading ? perFile.cover_image : undefined}
            onFile={(f) => setFilesChosen((x) => ({ ...x, cover: Boolean(f) }))} />
          <FileField id="c-promo-img" text="Banner image" accept="image/*" inputRef={promoImageRef}
            alreadyHas={Boolean(collection?.promo_image)} error={fieldErrors.promo_image}
            progress={uploading ? perFile.promo_image : undefined}
            onFile={(f) => setFilesChosen((x) => ({ ...x, banner: Boolean(f) }))} />
          <div className="sm:col-span-2" data-field="">
            <label className={label} htmlFor="c-vid">Promo video URL (YouTube or CDN)</label>
            <input id="c-vid" className={input} value={promoVideoUrl}
              placeholder="https://youtu.be/…" onChange={(e) => setPromoVideoUrl(e.target.value)} />
            {promoVideoUrl.trim() && isYouTube(promoVideoUrl) && (
              <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">YouTube link recognised.</p>
            )}
            <FieldError messages={fieldErrors.promo_video_url} />
          </div>
          <FileField id="c-audio" text="Promo audio" accept="audio/*" inputRef={promoAudioRef}
            alreadyHas={Boolean(collection?.promo_audio)} error={fieldErrors.promo_audio}
            progress={uploading ? perFile.promo_audio : undefined}
            onFile={(f) => setFilesChosen((x) => ({ ...x, audio: Boolean(f) }))} />
        </div>
      </fieldset>

      {/* Book picker */}
      <fieldset className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-4 transition-colors duration-300 focus-within:border-zinc-400 dark:focus-within:border-zinc-600">
        <legend className="px-1 text-sm font-semibold text-zinc-700 dark:text-zinc-300">
          Books in this collection ({selected.length})
        </legend>

        {selected.length === 0 ? (
          <p className="mb-3 text-sm text-zinc-500 dark:text-zinc-400">No books added yet — search below.</p>
        ) : (
          <>
            {picked.size > 0 ? (
              <div className="mb-2 flex flex-wrap items-center gap-3 rounded-md bg-emerald-50 px-3 py-1.5 text-xs dark:bg-emerald-950/40">
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">{picked.size} selected</span>
                <button type="button" onClick={removePicked}
                  className="font-medium text-red-600 hover:underline">Remove selected</button>
                <button type="button" onClick={clearPicked}
                  className="font-medium text-zinc-500 dark:text-zinc-400 hover:underline">Clear</button>
                <span className="text-zinc-500 dark:text-zinc-400">Drag any selected row to move them together.</span>
              </div>
            ) : (
              <p className="mb-2 text-xs text-zinc-500 dark:text-zinc-400">
                Drag the ⠿ handle to reorder (or use ↑ ↓). Tick rows to move several at once.
              </p>
            )}
            {/* The <ol> also handles drop so releasing on the insertion line
                (the gap between rows) still commits the move. */}
            <ol
              className="mb-4 space-y-1.5"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIndex !== null && insertAt !== null) applyDrop(insertAt);
                endDrag();
              }}
            >
              {selected.map((b, i) => (
                <li
                  key={b.id}
                  draggable
                  onDragStart={() => setDragIndex(i)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const after = e.clientY > rect.top + rect.height / 2;
                    const gap = after ? i + 1 : i;
                    if (insertAt !== gap) setInsertAt(gap);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation(); // don't double-apply via the <ol> handler
                    applyDrop(insertAt ?? i);
                    endDrag();
                  }}
                  onDragEnd={endDrag}
                  className={`relative flex items-center gap-2.5 rounded-md border bg-zinc-50 dark:bg-zinc-950 px-2 py-1.5 transition-colors ${rowClass(i)}`}
                >
                  {/* Insertion line (between-rows drop indicator) */}
                  {dragIndex !== null && insertAt === i && (
                    <span className="pointer-events-none absolute inset-x-2 -top-1 h-0.5 rounded bg-emerald-500" />
                  )}
                  {dragIndex !== null && i === selected.length - 1 && insertAt === selected.length && (
                    <span className="pointer-events-none absolute inset-x-2 -bottom-1 h-0.5 rounded bg-emerald-500" />
                  )}

                  <input type="checkbox" checked={picked.has(b.id)}
                    onChange={() => togglePick(b.id)}
                    className="shrink-0" aria-label={`Select ${b.title}`} />
                  <span className="cursor-grab select-none px-0.5 text-zinc-500 dark:text-zinc-400 active:cursor-grabbing" aria-hidden>
                    ⠿
                  </span>
                  <span className="w-5 text-center text-xs font-semibold text-zinc-500 dark:text-zinc-400">{i + 1}</span>
                  {/* pointer-events-none so grabbing the cover drags the ROW, not the image. */}
                  <span className="pointer-events-none shrink-0">
                    <BookCover src={b.cover_thumb ?? b.cover_image} title={b.title}
                      className="h-9 w-7 overflow-hidden rounded" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">{b.title}</span>
                    <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">{b.author_name}</span>
                  </span>
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-30 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 sm:h-8 sm:w-8" aria-label={`Move ${b.title} up`}><IconUp /></button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === selected.length - 1}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-30 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 sm:h-8 sm:w-8" aria-label={`Move ${b.title} down`}><IconDown /></button>
                  <button type="button" onClick={() => removeAt(i)}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-md text-zinc-500 hover:bg-red-50 hover:text-red-600 dark:text-zinc-400 dark:hover:bg-red-950/40 sm:h-8 sm:w-8" aria-label={`Remove ${b.title}`}><IconX /></button>
                </li>
              ))}
            </ol>
          </>
        )}

        <label className={label} htmlFor="c-search">Add books</label>
        <input id="c-search" className={input} value={query}
          placeholder="Search the catalogue by title or author…"
          onChange={(e) => setQuery(e.target.value)} />
        {searching && <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">Searching…</p>}
        {visibleResults.length > 0 && (
          <ul className="mt-2 max-h-56 divide-y divide-zinc-100 dark:divide-zinc-800 overflow-y-auto rounded-md border border-zinc-200 dark:border-zinc-800">
            {visibleResults.map((b) => (
              <li key={b.id}>
                <button type="button" onClick={() => add(b)}
                  className="flex w-full items-center gap-3 px-2 py-1.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/60">
                  <BookCover src={b.cover_thumb ?? b.cover_image} title={b.title}
                    className="h-9 w-7 shrink-0 overflow-hidden rounded" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">{b.title}</span>
                    <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">{b.author_name}</span>
                  </span>
                  <span className="text-lg text-emerald-600" aria-hidden>＋</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      <StickySaveBar dirty={dirty} uploading={uploading} progress={upload.pct} onCancel={upload.cancel}>
        <button type="submit" className={btnPrimary} disabled={busy}>
          {busy ? <><Spinner /> {uploading ? "Uploading…" : "Saving…"}</> : editing ? "Save collection" : "Create collection"}
        </button>
      </StickySaveBar>
    </form>
  );
}
