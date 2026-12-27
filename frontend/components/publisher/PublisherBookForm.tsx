"use client";

import { useRef, useState } from "react";
import { ApiError, createMyBook, submitMyBook, updateMyBook } from "@/lib/api";
import { serverMessage } from "@/lib/errors";
import type { PublisherBook } from "@/lib/types";
import { isYouTube } from "@/lib/youtube";
import { COVER_FALLBACK_HINT, FileField } from "@/components/admin/BookForm";
import { ReviewStatusBadge } from "@/components/publisher/StatusBadge";
import { Alert, btnPrimary, btnSecondary, input, label, muted, Spinner } from "@/components/ui";

const today = () => new Date().toISOString().slice(0, 10);

/** Create / edit form for a publisher's own book. Saves as a draft, or saves
 *  and sends it to the admin review queue in one step. */
export default function PublisherBookForm({
  book,
  onDone,
}: {
  book?: PublisherBook;
  /** Called after a successful save (and submit, if requested). */
  onDone: (saved: PublisherBook, submitted: boolean) => void;
}) {
  // After a first save the form keeps working on that same book, so a failed
  // "submit" step can never lead to a duplicate on retry.
  const [current, setCurrent] = useState<PublisherBook | undefined>(book);
  const editing = Boolean(current);

  const [title, setTitle] = useState(book?.title ?? "");
  const [authorName, setAuthorName] = useState(book?.author_name ?? "");
  const [price, setPrice] = useState(book?.price ?? "");
  const [published, setPublished] = useState(book?.published ?? today());
  const [description, setDescription] = useState(book?.description ?? "");
  const [pageCount, setPageCount] = useState(book?.page_count?.toString() ?? "");
  const [sampleStart, setSampleStart] = useState(book?.sample_start_page?.toString() ?? "1");
  const [samplePages, setSamplePages] = useState(book?.sample_pages?.toString() ?? "5");
  const [videoUrl, setVideoUrl] = useState(book?.video_url ?? "");
  const [audioDuration, setAudioDuration] = useState(book?.audio_duration?.toString() ?? "");
  const [videoDuration, setVideoDuration] = useState(book?.video_duration?.toString() ?? "");

  const [busy, setBusy] = useState<"save" | "submit" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const coverRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);

  function appendFile(form: FormData, key: string, ref: React.RefObject<HTMLInputElement | null>) {
    const file = ref.current?.files?.[0];
    if (file) form.append(key, file);
  }

  async function save(submit: boolean) {
    setError(null);
    setNotice(null);
    setFieldErrors({});
    setBusy(submit ? "submit" : "save");

    const form = new FormData();
    form.append("title", title);
    form.append("author_name", authorName);
    form.append("price", price || "0");
    form.append("published", published);
    form.append("description", description);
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

    let saved: PublisherBook;
    try {
      saved = current ? await updateMyBook(current.id, form) : await createMyBook(form);
      setCurrent(saved);
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      setError(serverMessage(err, "Something went wrong saving the book. Please try again."));
      setBusy(null);
      return;
    }

    if (!submit) {
      setBusy(null);
      setNotice("Saved.");
      onDone(saved, false);
      return;
    }
    try {
      const submitted = await submitMyBook(saved.id);
      setCurrent(submitted);
      onDone(submitted, true);
    } catch (err) {
      setError(
        `Your changes are saved, but the book couldn't be sent for review. ${serverMessage(err, "Please try again.")}`
      );
    } finally {
      setBusy(null);
    }
  }

  const err = (k: string) =>
    fieldErrors[k] ? <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors[k].join(" ")}</p> : null;

  const status = current?.review_status;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save(false);
      }}
      className="space-y-5"
    >
      <div className="rounded-lg border border-zinc-200 p-4 text-sm dark:border-zinc-800">
        <p className="font-medium text-zinc-900 dark:text-zinc-100">How review works</p>
        <ol className={`mt-1 list-decimal space-y-0.5 pl-5 ${muted}`}>
          <li>Save your book as a draft — only you can see it.</li>
          <li>Send it for review when it&apos;s ready. An admin checks the details and files.</li>
          <li>Once approved it goes live in the store and you earn on every sale.</li>
        </ol>
        {current && (
          <p className="mt-2 flex items-center gap-2">
            <span className={muted}>Current status:</span> <ReviewStatusBadge status={current.review_status} />
          </p>
        )}
      </div>

      {status === "rejected" && current?.review_note && (
        <Alert>
          <span className="font-medium">The reviewer asked for changes:</span> {current.review_note}
        </Alert>
      )}
      {status === "approved" && (
        <Alert kind="info">
          This book is live. Changing the <strong>price</strong> or any <strong>file</strong> sends it back to review,
          and it stays hidden from the store until an admin approves the update.
        </Alert>
      )}
      {error && <Alert>{error}</Alert>}
      {notice && <p role="status" className="text-sm font-medium text-green-700 dark:text-green-400">{notice}</p>}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className={label} htmlFor="pb-title">Title *</label>
          <input id="pb-title" className={input} value={title} required onChange={(e) => setTitle(e.target.value)} />
          {err("title")}
        </div>
        <div>
          <label className={label} htmlFor="pb-author">Author *</label>
          <input id="pb-author" className={input} value={authorName} required
            onChange={(e) => setAuthorName(e.target.value)} />
          {err("author_name")}
          {err("author")}
        </div>
        <div>
          <label className={label} htmlFor="pb-price">Price (₹ INR) *</label>
          <input id="pb-price" className={input} value={price} required inputMode="decimal" placeholder="199"
            onChange={(e) => setPrice(e.target.value)} />
          {err("price")}
        </div>
        <div>
          <label className={label} htmlFor="pb-published">Published date *</label>
          <input id="pb-published" type="date" className={input} value={published} required
            onChange={(e) => setPublished(e.target.value)} />
          {err("published")}
        </div>
        <div>
          <label className={label} htmlFor="pb-pages">Page count</label>
          <input id="pb-pages" className={input} value={pageCount} inputMode="numeric" placeholder="e.g. 320"
            onChange={(e) => setPageCount(e.target.value)} />
          {err("page_count")}
        </div>

        <div>
          <label className={label} htmlFor="pb-sample-start">Free sample starts on page</label>
          <input id="pb-sample-start" type="number" min={1} className={input} value={sampleStart}
            onChange={(e) => setSampleStart(e.target.value)} />
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Pick a strong opening, not the title or contents pages. Count pages as the PDF file does.
          </p>
          {err("sample_start_page")}
        </div>

        <div>
          <label className={label} htmlFor="pb-sample-pages">Free sample length (pages)</label>
          <input id="pb-sample-pages" type="number" min={0} max={50} className={input} value={samplePages}
            onChange={(e) => setSamplePages(e.target.value)} />
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">0 turns the sample off. It is never the whole book.</p>
          {err("sample_pages")}
        </div>
        <div className="sm:col-span-2">
          <label className={label} htmlFor="pb-desc">Description</label>
          <textarea id="pb-desc" className={`${input} min-h-24`} value={description}
            onChange={(e) => setDescription(e.target.value)} />
          {err("description")}
        </div>
      </div>

      <fieldset className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <legend className="px-1 text-sm font-semibold text-zinc-700 dark:text-zinc-300">Media</legend>
        <p className={`mb-3 text-xs ${muted}`}>
          The cover is public. PDF / audio / video are private and streamed only to buyers. Add at least one
          readable, listenable or watchable file before sending the book for review.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FileField id="pb-cover" text="Cover photo" accept="image/*" inputRef={coverRef}
            alreadyHas={Boolean(current?.cover_image)}
            hint={current?.cover_image ? undefined : COVER_FALLBACK_HINT} />
          <FileField id="pb-pdf" text="PDF (read)" accept="application/pdf" inputRef={pdfRef}
            alreadyHas={current?.has_pdf} />
          <FileField id="pb-audio" text="Audiobook (listen)" accept="audio/*" inputRef={audioRef}
            alreadyHas={current?.has_audio} />
          <div>
            <label className={label} htmlFor="pb-aud-dur">Audio length (seconds)</label>
            <input id="pb-aud-dur" className={input} value={audioDuration} inputMode="numeric"
              placeholder="optional, e.g. 18720" onChange={(e) => setAudioDuration(e.target.value)} />
            {err("audio_duration")}
          </div>
          <FileField id="pb-video" text="Video file (watch)" accept="video/*" inputRef={videoRef}
            alreadyHas={current?.video_url ? false : current?.has_video} />
          <div>
            <label className={label} htmlFor="pb-vid-dur">Video length (seconds)</label>
            <input id="pb-vid-dur" className={input} value={videoDuration} inputMode="numeric"
              placeholder="optional, e.g. 2880" onChange={(e) => setVideoDuration(e.target.value)} />
            {err("video_duration")}
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="pb-vurl">…or video URL (YouTube or CDN)</label>
            <input id="pb-vurl" className={input} value={videoUrl} placeholder="https://youtu.be/…"
              onChange={(e) => setVideoUrl(e.target.value)} />
            {videoUrl.trim() && (
              <p className={`mt-1 text-xs ${muted}`}>
                {isYouTube(videoUrl)
                  ? "✅ Recognised as a YouTube link — it'll play in an embedded player."
                  : "Will be served as a direct video source."}
              </p>
            )}
            {err("video_url")}
          </div>
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <button type="submit" className={btnSecondary} disabled={busy !== null}>
          {busy === "save" ? <Spinner /> : editing ? "Save changes" : "Save as draft"}
        </button>
        {status !== "pending" && (
          <button type="button" className={btnPrimary} disabled={busy !== null} onClick={() => void save(true)}>
            {busy === "submit" ? <Spinner /> : status === "approved" ? "Save & resubmit for review" : "Save & send for review"}
          </button>
        )}
      </div>
    </form>
  );
}
