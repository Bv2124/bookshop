"use client";

import { useRef, useState } from "react";
import { ApiError, submitMyBook } from "@/lib/api";
import { serverMessage } from "@/lib/errors";
import type { PublisherBook } from "@/lib/types";
import { toast } from "@/lib/toast";
import {
  formatDurationInput,
  hasFiles,
  mediaDuration,
  normalisePrice,
  parseDuration,
  pdfPageCount,
  UploadCancelled,
  uploadMyBook,
} from "@/lib/upload";
import {
  COVER_FALLBACK_HINT,
  Disclosure,
  FieldError,
  FileField,
  fileProgress,
  RequiredNote,
  scrollToFirstError,
  Section,
  StickySaveBar,
} from "@/components/admin/FormKit";
import { DurationField, PriceField, VideoSource, type VideoMode } from "@/components/admin/BookFields";
import { IconCheck } from "@/components/admin/icons";
import { useUnsavedChanges } from "@/components/admin/useUnsavedChanges";
import { useUpload } from "@/components/admin/useUpload";
import { Alert, btnPrimary, btnSecondary, input, label, muted, Spinner } from "@/components/ui";

const today = () => new Date().toISOString().slice(0, 10);

type FileKey = "cover_image" | "pdf_file" | "audio_file" | "video_file";
const FILE_ORDER: FileKey[] = ["cover_image", "pdf_file", "audio_file", "video_file"];
const ADVANCED_KEYS = ["sample_start_page", "sample_pages", "page_count", "audio_duration", "video_duration"];

/** Draft → In review → Live, with the current step marked (goal gradient). */
function Stepper({ book }: { book?: PublisherBook }) {
  const status = book?.review_status ?? "draft";
  const current = status === "approved" ? 2 : status === "pending" ? 1 : 0;
  const steps = [
    { label: status === "rejected" ? "Changes requested" : "Draft", hint: "Only you can see it" },
    { label: "In review", hint: "An admin checks it" },
    { label: book?.review_status === "approved" && !book.is_published ? "Approved (hidden)" : "Live", hint: "On sale in the store" },
  ];
  return (
    <ol aria-label="Book progress" className="grid grid-cols-3 gap-2">
      {steps.map((s, i) => {
        const done = i < current;
        const now = i === current;
        return (
          <li key={s.label} aria-current={now ? "step" : undefined} className="min-w-0">
            <div
              className={`mb-1.5 h-1.5 rounded-full ${
                done || now
                  ? status === "rejected" && now
                    ? "bg-red-500"
                    : now && i < 2
                      ? "bg-amber-500"
                      : "bg-emerald-500"
                  : "bg-zinc-200 dark:bg-zinc-800"
              }`}
            />
            <p className={`flex items-center gap-1 text-sm ${now ? "font-semibold text-zinc-900 dark:text-zinc-100" : muted}`}>
              {done && <IconCheck className="h-3.5 w-3.5 text-emerald-600" />}
              {s.label}
              {now && <span className="sr-only"> (current step)</span>}
            </p>
            <p className={`hidden text-xs sm:block ${muted}`}>{s.hint}</p>
          </li>
        );
      })}
    </ol>
  );
}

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
  const [videoMode, setVideoMode] = useState<VideoMode>(book?.video_url ? "link" : "file");
  const [videoUrl, setVideoUrl] = useState(book?.video_url ?? "");
  const [audioDuration, setAudioDuration] = useState(formatDurationInput(book?.audio_duration));
  const [videoDuration, setVideoDuration] = useState(formatDurationInput(book?.video_duration));

  const [files, setFiles] = useState<Partial<Record<FileKey, File | null>>>({});
  const [notes, setNotes] = useState<Partial<Record<FileKey, string>>>({});
  const [sending, setSending] = useState<{ key: string; size: number }[]>([]);

  const [busy, setBusy] = useState<"save" | "submit" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const upload = useUpload();

  const formRef = useRef<HTMLFormElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const refs: Record<FileKey, React.RefObject<HTMLInputElement | null>> = {
    cover_image: coverRef,
    pdf_file: pdfRef,
    audio_file: audioRef,
    video_file: videoRef,
  };

  const snapshot = JSON.stringify([
    title, authorName, price, published, description, pageCount, sampleStart, samplePages,
    videoMode === "link" ? videoUrl : "", audioDuration, videoDuration,
  ]);
  const [baseline, setBaseline] = useState(snapshot);
  const filesChosen = Object.values(files).some(Boolean);
  const dirty = (snapshot !== baseline || filesChosen) && busy === null;
  useUnsavedChanges(dirty || busy !== null, busy ? "A save is still running. Leave and cancel it?" : undefined);

  const status = current?.review_status;

  // "Ready to send for review" checklist (goal gradient + client-side rule check).
  const hasContent = Boolean(
    current?.has_pdf || current?.has_audio || current?.has_video || files.pdf_file || files.audio_file ||
    (videoMode === "file" ? files.video_file || (current?.has_video && !current?.video_url) : videoUrl.trim())
  );
  const cleanPrice = normalisePrice(price);
  const checklist = [
    { ok: Boolean(title.trim()), text: "Title", required: true },
    { ok: Boolean(authorName.trim()), text: "Author", required: true },
    { ok: /^\d+(\.\d{1,2})?$/.test(cleanPrice), text: "Price", required: true },
    { ok: hasContent, text: "At least one PDF, audiobook or video", required: true },
    { ok: Boolean(current?.cover_image || files.cover_image), text: "Cover photo (recommended)", required: false },
    { ok: Boolean(description.trim()), text: "Description (recommended)", required: false },
  ];
  const ready = checklist.every((c) => c.ok || !c.required);

  function chooseFile(key: FileKey, file: File | null) {
    setFiles((f) => ({ ...f, [key]: file }));
    setNotes((n) => ({ ...n, [key]: undefined }));
    if (!file) return;
    if (key === "audio_file" || key === "video_file") {
      void mediaDuration(file).then((secs) => {
        if (!secs) return;
        const text = formatDurationInput(secs);
        (key === "audio_file" ? setAudioDuration : setVideoDuration)(text);
        setNotes((n) => ({ ...n, [key]: `length ${text} filled in` }));
      });
    }
    if (key === "pdf_file") {
      void pdfPageCount(file).then((n) => {
        if (!n) return;
        setPageCount(String(n));
        setNotes((x) => ({ ...x, pdf_file: `${n} pages counted` }));
      });
    }
  }

  function clientErrors(submit: boolean): Record<string, string[]> {
    const errs: Record<string, string[]> = {};
    if (!title.trim()) errs.title = ["Enter the book's title."];
    if (!authorName.trim()) errs.author_name = ["Enter the author's name."];
    if (!cleanPrice) errs.price = ["Enter a price (0 makes the book free)."];
    else if (!/^\d+(\.\d{1,2})?$/.test(cleanPrice)) errs.price = ["Write the price as a number, e.g. 199 or 199.50."];
    if (Number.isNaN(parseDuration(audioDuration))) errs.audio_duration = ["Write the length as 18720, 5:12:00 or 5h 12m."];
    if (Number.isNaN(parseDuration(videoDuration))) errs.video_duration = ["Write the length as 2880, 48:00 or 48m."];
    if (pageCount.trim() && !/^\d+$/.test(pageCount.trim())) errs.page_count = ["Use a whole number of pages."];
    if (submit && !hasContent) errs.pdf_file = ["Add a PDF, an audiobook or a video before sending the book for review."];
    return errs;
  }

  /** Would this save send an approved, live book back to review? */
  function pullsFromStore(): boolean {
    if (status !== "approved" || !current) return false;
    const priceChanged = Number(cleanPrice) !== Number(current.price);
    const linkChanged = videoMode === "link" && videoUrl.trim() !== (current.video_url ?? "");
    return priceChanged || filesChosen || linkChanged;
  }

  async function save(submit: boolean) {
    if (busy) return;
    setError(null);
    setFieldErrors({});
    const errs = clientErrors(submit);
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      setError("Please fix the highlighted fields.");
      scrollToFirstError(formRef.current);
      return;
    }
    if (
      pullsFromStore() &&
      !window.confirm(
        `“${current!.title}” is live. Changing the price or a file sends it back to review, and it stays hidden from the store until an admin approves the update.\n\nSave anyway?`
      )
    ) {
      return;
    }
    setPrice(cleanPrice);

    const form = new FormData();
    form.append("title", title.trim());
    form.append("author_name", authorName.trim());
    form.append("price", cleanPrice);
    form.append("published", published);
    form.append("description", description);
    if (pageCount.trim()) form.append("page_count", pageCount.trim());
    if (sampleStart) form.append("sample_start_page", sampleStart);
    if (samplePages) form.append("sample_pages", samplePages);
    const aud = parseDuration(audioDuration);
    const vid = parseDuration(videoDuration);
    if (aud !== null) form.append("audio_duration", String(aud));
    if (vid !== null) form.append("video_duration", String(vid));
    if (videoMode === "link") form.append("video_url", videoUrl.trim());
    else if (files.video_file) form.append("video_url", "");
    const list: { key: string; size: number }[] = [];
    for (const key of FILE_ORDER) {
      if (key === "video_file" && videoMode === "link") continue;
      const file = refs[key].current?.files?.[0];
      if (file) {
        form.append(key, file);
        list.push({ key, size: file.size });
      }
    }
    setSending(list);
    setBusy(submit ? "submit" : "save");

    let saved: PublisherBook;
    try {
      saved = await upload.run((opts) =>
        uploadMyBook(form, current?.id, hasFiles(form) ? opts : { signal: opts.signal })
      );
      setCurrent(saved);
      setBaseline(snapshot);
      setFiles({});
      for (const r of Object.values(refs)) if (r.current) r.current.value = "";
    } catch (err) {
      setBusy(null);
      if (err instanceof UploadCancelled) {
        toast("Upload cancelled. Nothing was saved.");
        return;
      }
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      setError(serverMessage(err, "Something went wrong saving the book. Please try again."));
      scrollToFirstError(formRef.current);
      return;
    }

    if (!submit) {
      setBusy(null);
      toast(saved.review_status === "pending" ? "Saved. It's back in the review queue." : "Saved as a draft.", {
        tone: "success",
      });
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
      scrollToFirstError(formRef.current);
    } finally {
      setBusy(null);
    }
  }

  const perFile = fileProgress(sending, upload.progress);
  const uploading = busy !== null && upload.progress !== null && sending.length > 0;
  const errs = (k: string) => fieldErrors[k];
  const err = (k: string) => <FieldError messages={fieldErrors[k]} />;

  const advancedHasData = sampleStart !== "1" || samplePages !== "5";
  const advancedHasError = ADVANCED_KEYS.some((k) => fieldErrors[k]);
  const advancedSummary = [
    Number(samplePages) > 0 ? `Sample: ${samplePages} pages from p. ${sampleStart}` : "No free sample",
    pageCount ? `${pageCount} pages` : null,
    audioDuration ? `Audio ${audioDuration}` : null,
    videoDuration ? `Video ${videoDuration}` : null,
  ].filter(Boolean).join(" · ");

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save(false);
      }}
      className="space-y-5"
    >
      <div className="space-y-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <Stepper book={current} />
        <p className={`text-xs ${muted}`}>
          Save a draft any time. Send it for review when the checklist is done; once an admin approves it, it goes
          live and you earn on every sale.
        </p>
      </div>

      {status === "rejected" && current?.review_note && (
        <Alert>
          <span className="font-medium">The reviewer asked for changes:</span> {current.review_note}
        </Alert>
      )}
      {status === "approved" && (
        <Alert kind="info">
          This book is live. Changing the <strong>price</strong> or any <strong>file</strong> sends it back to review,
          and it stays hidden from the store until an admin approves the update. Title, description and the sample
          can be changed freely.
        </Alert>
      )}
      {error && (
        <div data-form-alert="" tabIndex={-1} className="outline-none">
          <Alert>{error}</Alert>
        </div>
      )}
      <RequiredNote />

      <Section title="Basics">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2" data-field="">
            <label className={label} htmlFor="pb-title">Title *</label>
            <input id="pb-title" className={input} value={title} required aria-invalid={errs("title") ? true : undefined}
              onChange={(e) => setTitle(e.target.value)} />
            {err("title")}
          </div>
          <div data-field="">
            <label className={label} htmlFor="pb-author">Author *</label>
            <input id="pb-author" className={input} value={authorName} required
              aria-invalid={errs("author_name") || errs("author") ? true : undefined}
              onChange={(e) => setAuthorName(e.target.value)} />
            {err("author_name")}
            {err("author")}
          </div>
          <PriceField id="pb-price" value={price} onChange={setPrice} error={errs("price")} />
          <div data-field="">
            <label className={label} htmlFor="pb-published">Published date *</label>
            <input id="pb-published" type="date" className={input} value={published} required
              onChange={(e) => setPublished(e.target.value)} />
            {err("published")}
          </div>
          <div className="sm:col-span-2" data-field="">
            <label className={label} htmlFor="pb-desc">Description</label>
            <textarea id="pb-desc" className={`${input} min-h-24`} value={description}
              onChange={(e) => setDescription(e.target.value)} />
            {err("description")}
          </div>
        </div>
      </Section>

      <Section
        title="Content files"
        description="The cover is public. PDF, audio and video are private and streamed only to buyers. Add at least one readable, listenable or watchable file before sending the book for review."
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <FileField id="pb-cover" text="Cover photo" accept="image/*" inputRef={coverRef}
            alreadyHas={Boolean(current?.cover_image)}
            hint={current?.cover_image ? undefined : COVER_FALLBACK_HINT}
            error={errs("cover_image")} progress={uploading ? perFile.cover_image : undefined}
            onFile={(f) => chooseFile("cover_image", f)} />
          <FileField id="pb-pdf" text="PDF (read)" accept="application/pdf" inputRef={pdfRef}
            alreadyHas={current?.has_pdf} error={errs("pdf_file")} note={notes.pdf_file}
            progress={uploading ? perFile.pdf_file : undefined}
            onFile={(f) => chooseFile("pdf_file", f)} />
          <FileField id="pb-audio" text="Audiobook (listen)" accept="audio/*" inputRef={audioRef}
            alreadyHas={current?.has_audio} error={errs("audio_file")} note={notes.audio_file}
            progress={uploading ? perFile.audio_file : undefined}
            onFile={(f) => chooseFile("audio_file", f)} />
          <div className="sm:col-span-2">
            <VideoSource
              idPrefix="pb"
              mode={videoMode}
              onMode={setVideoMode}
              url={videoUrl}
              onUrl={setVideoUrl}
              urlError={errs("video_url")}
              file={
                <FileField id="pb-video" text="Video file (watch)" accept="video/*" inputRef={videoRef}
                  alreadyHas={current?.video_url ? false : current?.has_video} error={errs("video_file")}
                  note={notes.video_file} progress={uploading ? perFile.video_file : undefined}
                  onFile={(f) => chooseFile("video_file", f)} />
              }
            />
          </div>
        </div>
      </Section>

      <Disclosure
        title="Advanced (sample, page count, lengths)"
        summary={advancedSummary}
        forceOpen={advancedHasData || advancedHasError}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div data-field="">
            <label className={label} htmlFor="pb-sample-start">Free sample starts on page</label>
            <input id="pb-sample-start" type="number" min={1} className={input} value={sampleStart}
              onChange={(e) => setSampleStart(e.target.value)} />
            <p className={`mt-1 text-xs ${muted}`}>
              Pick a strong opening, not the title or contents pages. Count pages as the PDF file does.
            </p>
            {err("sample_start_page")}
          </div>
          <div data-field="">
            <label className={label} htmlFor="pb-sample-pages">Free sample length (pages)</label>
            <input id="pb-sample-pages" type="number" min={0} max={50} className={input} value={samplePages}
              onChange={(e) => setSamplePages(e.target.value)} />
            <p className={`mt-1 text-xs ${muted}`}>0 turns the sample off. It is never the whole book.</p>
            {err("sample_pages")}
          </div>
          <div data-field="">
            <label className={label} htmlFor="pb-pages">Page count</label>
            <input id="pb-pages" className={input} value={pageCount} inputMode="numeric" placeholder="Counted from the PDF"
              onChange={(e) => setPageCount(e.target.value)} />
            {err("page_count")}
          </div>
          <DurationField id="pb-aud-dur" label="Audio length" value={audioDuration} onChange={setAudioDuration}
            error={errs("audio_duration")} />
          <DurationField id="pb-vid-dur" label="Video length" value={videoDuration} onChange={setVideoDuration}
            error={errs("video_duration")} />
        </div>
      </Disclosure>

      {status !== "pending" && (
        <section aria-labelledby="pb-ready" className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
          <h2 id="pb-ready" className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
            Ready to send for review? {checklist.filter((c) => c.ok).length}/{checklist.length}
          </h2>
          <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
            {checklist.map((c) => (
              <li key={c.text} className="flex items-center gap-2">
                <span
                  className={`grid h-5 w-5 shrink-0 place-items-center rounded-full ${
                    c.ok
                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                      : c.required
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                        : "bg-zinc-100 text-zinc-400 dark:bg-zinc-800"
                  }`}
                >
                  {c.ok ? <IconCheck className="h-3 w-3" /> : <span aria-hidden="true">·</span>}
                </span>
                <span className={c.ok ? "text-zinc-700 dark:text-zinc-300" : muted}>
                  {c.text}
                  <span className="sr-only">{c.ok ? " (done)" : " (to do)"}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <StickySaveBar dirty={dirty} uploading={uploading} progress={upload.pct} onCancel={upload.cancel}>
        <button type="submit" className={btnSecondary} disabled={busy !== null}>
          {busy === "save" ? <><Spinner /> {uploading ? "Uploading…" : "Saving…"}</> : editing ? "Save changes" : "Save as draft"}
        </button>
        {status !== "pending" && (
          <button
            type="button"
            className={btnPrimary}
            disabled={busy !== null || !ready}
            aria-describedby="pb-ready"
            title={ready ? undefined : "Finish the checklist first"}
            onClick={() => void save(true)}
          >
            {busy === "submit" ? (
              <><Spinner /> {uploading ? "Uploading…" : "Sending…"}</>
            ) : status === "approved" ? (
              "Save & resubmit for review"
            ) : (
              "Save & send for review"
            )}
          </button>
        )}
      </StickySaveBar>
    </form>
  );
}
