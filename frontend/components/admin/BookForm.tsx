"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, createBook, listAuthors, updateBook } from "@/lib/api";
import type { Author, Book } from "@/lib/types";
import { isYouTube } from "@/lib/youtube";
import { Alert, btnPrimary, btnSecondary, input, label, Spinner } from "@/components/ui";

const today = () => new Date().toISOString().slice(0, 10);

/** A labelled file input that shows whether the book already has that media. */
export function FileField({
  id,
  text,
  accept,
  inputRef,
  alreadyHas,
}: {
  id: string;
  text: string;
  accept: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  alreadyHas?: boolean;
}) {
  const [name, setName] = useState<string | null>(null);
  return (
    <div>
      <label className={label} htmlFor={id}>
        {text}{" "}
        {alreadyHas && (
          <span className="font-normal text-emerald-600">· uploaded ✓ (replace below)</span>
        )}
      </label>
      <input
        id={id}
        ref={inputRef}
        type="file"
        accept={accept}
        onChange={(e) => setName(e.target.files?.[0]?.name ?? null)}
        className="block w-full text-sm text-zinc-600 dark:text-zinc-400 file:mr-3 file:rounded-md file:border-0 file:bg-zinc-900 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-zinc-700"
      />
      {name && <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Selected: {name}</p>}
    </div>
  );
}

export default function BookForm({
  book,
  onSaved,
}: {
  book?: Book;
  onSaved: (saved: Book) => void;
}) {
  const editing = Boolean(book);

  const [title, setTitle] = useState(book?.title ?? "");
  const [authorName, setAuthorName] = useState(book?.author_name ?? "");
  const [price, setPrice] = useState(book?.price ?? "");
  const [published, setPublished] = useState(book?.published ?? today());
  const [description, setDescription] = useState(book?.description ?? "");
  const [pageCount, setPageCount] = useState(book?.page_count?.toString() ?? "");
  const [sampleStart, setSampleStart] = useState(book?.sample_start_page?.toString() ?? "1");
  const [samplePages, setSamplePages] = useState(book?.sample_pages?.toString() ?? "5");
  const [videoUrl, setVideoUrl] = useState(book?.video_url ?? "");
  const [audioDuration, setAudioDuration] = useState(
    book?.audio_duration?.toString() ?? ""
  );
  const [videoDuration, setVideoDuration] = useState(
    book?.video_duration?.toString() ?? ""
  );
  const [isPublished, setIsPublished] = useState(book?.is_published ?? true);
  const [inStock, setInStock] = useState(book?.in_stock ?? true);

  const [authors, setAuthors] = useState<Author[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const coverRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    listAuthors({ page: 1, fields: "name" })
      .then((res) => setAuthors(res.results))
      .catch(() => {});
  }, []);

  function appendFile(form: FormData, key: string, ref: React.RefObject<HTMLInputElement | null>) {
    const file = ref.current?.files?.[0];
    if (file) form.append(key, file);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setBusy(true);

    const form = new FormData();
    form.append("title", title);
    form.append("author_name", authorName);
    form.append("price", price || "0");
    form.append("published", published);
    form.append("description", description);
    form.append("is_published", String(isPublished));
    form.append("in_stock", String(inStock));
    if (pageCount) form.append("page_count", pageCount);
    if (sampleStart) form.append("sample_start_page", sampleStart);
    if (samplePages) form.append("sample_pages", samplePages);
    if (audioDuration) form.append("audio_duration", audioDuration);
    if (videoDuration) form.append("video_duration", videoDuration);
    form.append("video_url", videoUrl.trim());
    appendFile(form, "cover_image", coverRef);
    appendFile(form, "pdf_file", pdfRef);
    appendFile(form, "audio_file", audioRef);
    appendFile(form, "video_file", videoRef);

    try {
      const saved = editing ? await updateBook(book!.id, form) : await createBook(form);
      onSaved(saved);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setError("Something went wrong saving the book.");
      }
    } finally {
      // Always release the button — after a successful edit the form stays
      // mounted and must be usable for the next save.
      setBusy(false);
    }
  }

  const err = (k: string) =>
    fieldErrors[k] ? (
      <p className="mt-1 text-xs text-red-600">{fieldErrors[k].join(" ")}</p>
    ) : null;

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      {error && <Alert>{error}</Alert>}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className={label} htmlFor="title">Title *</label>
          <input id="title" className={input} value={title} required
            onChange={(e) => setTitle(e.target.value)} />
          {err("title")}
        </div>

        <div>
          <label className={label} htmlFor="author">Author *</label>
          <input id="author" className={input} value={authorName} required list="author-list"
            placeholder="Type a name (new authors are created)"
            onChange={(e) => setAuthorName(e.target.value)} />
          <datalist id="author-list">
            {authors.map((a) => <option key={a.id} value={a.name} />)}
          </datalist>
          {err("author")}
          {err("author_name")}
        </div>

        <div>
          <label className={label} htmlFor="price">Price (₹ INR) *</label>
          <input id="price" className={input} value={price} required inputMode="decimal"
            placeholder="199" onChange={(e) => setPrice(e.target.value)} />
          {err("price")}
        </div>

        <div>
          <label className={label} htmlFor="published">Published date *</label>
          <input id="published" type="date" className={input} value={published} required
            onChange={(e) => setPublished(e.target.value)} />
          {err("published")}
        </div>

        <div>
          <label className={label} htmlFor="pages">Page count</label>
          <input id="pages" className={input} value={pageCount} inputMode="numeric"
            placeholder="e.g. 320" onChange={(e) => setPageCount(e.target.value)} />
          {err("page_count")}
        </div>

        <div>
          <label className={label} htmlFor="sample-start">Free sample starts on page</label>
          <input id="sample-start" type="number" min={1} className={input} value={sampleStart}
            onChange={(e) => setSampleStart(e.target.value)} />
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Pick a strong opening, not the title or contents pages. Count pages as the PDF file does.
          </p>
          {err("sample_start_page")}
        </div>

        <div>
          <label className={label} htmlFor="sample-pages">Free sample length (pages)</label>
          <input id="sample-pages" type="number" min={0} max={50} className={input} value={samplePages}
            onChange={(e) => setSamplePages(e.target.value)} />
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">0 turns the sample off. It is never the whole book.</p>
          {err("sample_pages")}
        </div>

        <div className="sm:col-span-2">
          <label className={label} htmlFor="desc">Description</label>
          <textarea id="desc" className={`${input} min-h-24`} value={description}
            onChange={(e) => setDescription(e.target.value)} />
        </div>
      </div>

      {/* Media */}
      <fieldset className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-4">
        <legend className="px-1 text-sm font-semibold text-zinc-700 dark:text-zinc-300">Media</legend>
        <p className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">
          Cover is public. PDF / audio / video are private and streamed only to buyers.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FileField id="cover" text="Cover image" accept="image/*" inputRef={coverRef}
            alreadyHas={Boolean(book?.cover_image)} />
          <FileField id="pdf" text="PDF (read)" accept="application/pdf" inputRef={pdfRef}
            alreadyHas={book?.has_pdf} />
          <FileField id="audio" text="Audiobook (listen)" accept="audio/*" inputRef={audioRef}
            alreadyHas={book?.has_audio} />
          {/* Lengths sit next to their upload so they're always editable;
              the store shows them as "5 h 12 min" on the book page. */}
          <div>
            <label className={label} htmlFor="aud-dur">Audio length (seconds)</label>
            <input id="aud-dur" className={input} value={audioDuration} inputMode="numeric"
              placeholder="optional, e.g. 18720" onChange={(e) => setAudioDuration(e.target.value)} />
            {err("audio_duration")}
          </div>
          <FileField id="video" text="Video file (watch)" accept="video/*" inputRef={videoRef}
            alreadyHas={Boolean(book?.video_url) ? false : book?.has_video} />
          <div>
            <label className={label} htmlFor="vid-dur">Video length (seconds)</label>
            <input id="vid-dur" className={input} value={videoDuration} inputMode="numeric"
              placeholder="optional, e.g. 2880" onChange={(e) => setVideoDuration(e.target.value)} />
            {err("video_duration")}
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="vurl">
              …or video URL (YouTube or CDN)
            </label>
            <input id="vurl" className={input} value={videoUrl}
              placeholder="https://youtu.be/…  or  https://cdn.example.com/clip.mp4"
              onChange={(e) => setVideoUrl(e.target.value)} />
            {videoUrl.trim() && (
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                {isYouTube(videoUrl)
                  ? "✅ Recognised as a YouTube link — it'll play in an embedded player."
                  : "Will be served as a direct video source."}
              </p>
            )}
            {err("video_url")}
          </div>
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-5">
        <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input type="checkbox" checked={isPublished}
            onChange={(e) => setIsPublished(e.target.checked)} />
          Published (visible in store)
        </label>
        <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input type="checkbox" checked={inStock}
            onChange={(e) => setInStock(e.target.checked)} />
          Available for purchase
        </label>
      </div>

      <div className="flex gap-2">
        <button type="submit" className={btnPrimary} disabled={busy}>
          {busy ? <Spinner /> : editing ? "Save changes" : "Create book"}
        </button>
      </div>
    </form>
  );
}
