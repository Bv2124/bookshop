"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, listAuthors } from "@/lib/api";
import type { Author, Book } from "@/lib/types";
import {
  formatDurationInput,
  hasFiles,
  mediaDuration,
  normalisePrice,
  parseDuration,
  pdfPageCount,
  UploadCancelled,
  uploadBook,
} from "@/lib/upload";
import { toast } from "@/lib/toast";
import { Alert, btnPrimary, input, label, Spinner } from "@/components/ui";
import ChaptersEditor, { chaptersPayload, rowsFromChapters } from "./ChaptersEditor";
import type { ChapterRow } from "./ChaptersEditor";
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
} from "./FormKit";
import { DurationField, PriceField, VideoSource, type VideoMode } from "./BookFields";
import { useUnsavedChanges } from "./useUnsavedChanges";
import { useUpload } from "./useUpload";

// Kept for older imports; the components now live in FormKit.
export { COVER_FALLBACK_HINT, FileField };

const today = () => new Date().toISOString().slice(0, 10);

type FileKey = "cover_image" | "pdf_file" | "audio_file" | "video_file" | "video_captions";
const FILE_ORDER: FileKey[] = ["cover_image", "pdf_file", "audio_file", "video_file", "video_captions"];
const ADVANCED_KEYS = ["sample_start_page", "sample_pages", "page_count", "audio_duration", "video_duration", "chapters"];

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
  const [videoMode, setVideoMode] = useState<VideoMode>(book?.video_url ? "link" : "file");
  const [videoUrl, setVideoUrl] = useState(book?.video_url ?? "");
  const [audioDuration, setAudioDuration] = useState(formatDurationInput(book?.audio_duration));
  const [videoDuration, setVideoDuration] = useState(formatDurationInput(book?.video_duration));
  const [isPublished, setIsPublished] = useState(book?.is_published ?? true);
  const [inStock, setInStock] = useState(book?.in_stock ?? true);
  const [chapters, setChapters] = useState<ChapterRow[]>(() => rowsFromChapters(book?.chapters));
  // Only send chapters when they were touched, so a save never rewrites them needlessly.
  const [chaptersTouched, setChaptersTouched] = useState(false);
  const [chaptersError, setChaptersError] = useState<string | null>(null);

  // Chosen files, so the form knows it's dirty and can show per-file progress.
  const [files, setFiles] = useState<Partial<Record<FileKey, File | null>>>({});
  const [notes, setNotes] = useState<Partial<Record<FileKey, string>>>({});

  const [authors, setAuthors] = useState<Author[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const upload = useUpload();
  // The files in the request being sent, in body order (for per-file progress).
  const [sending, setSending] = useState<{ key: string; size: number }[]>([]);

  const formRef = useRef<HTMLFormElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const captionsRef = useRef<HTMLInputElement>(null);
  const refs: Record<FileKey, React.RefObject<HTMLInputElement | null>> = {
    cover_image: coverRef,
    pdf_file: pdfRef,
    audio_file: audioRef,
    video_file: videoRef,
    video_captions: captionsRef,
  };

  // Dirty = any field differs from what the form opened with, or a file is chosen.
  const snapshot = JSON.stringify([
    title, authorName, price, published, description, pageCount, sampleStart, samplePages,
    videoMode === "link" ? videoUrl : "", audioDuration, videoDuration, isPublished, inStock,
    chaptersTouched,
  ]);
  const [initial] = useState(snapshot);
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const filesChosen = Object.values(files).some(Boolean);
  const dirty = (snapshot !== (savedSnapshot ?? initial) || filesChosen) && !busy;
  useUnsavedChanges(dirty || busy, busy ? "An upload is still running. Leave and cancel it?" : undefined);

  useEffect(() => {
    listAuthors({ page: 1, fields: "name" })
      .then((res) => setAuthors(res.results))
      .catch(() => {});
  }, []);

  function chooseFile(key: FileKey, file: File | null) {
    setFiles((f) => ({ ...f, [key]: file }));
    setNotes((n) => ({ ...n, [key]: undefined }));
    if (!file) return;
    // Read facts from the file so nobody has to type them (Tesler).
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

  function clientErrors(): Record<string, string[]> {
    const errs: Record<string, string[]> = {};
    if (!title.trim()) errs.title = ["Enter the book's title."];
    if (!authorName.trim()) errs.author_name = ["Enter the author's name."];
    const p = normalisePrice(price);
    if (!p) errs.price = ["Enter a price (0 makes the book free)."];
    else if (!/^\d+(\.\d{1,2})?$/.test(p)) errs.price = ["Write the price as a number, e.g. 199 or 199.50."];
    if (Number.isNaN(parseDuration(audioDuration))) errs.audio_duration = ["Write the length as 18720, 5:12:00 or 5h 12m."];
    if (Number.isNaN(parseDuration(videoDuration))) errs.video_duration = ["Write the length as 2880, 48:00 or 48m."];
    if (pageCount.trim() && !/^\d+$/.test(pageCount.trim())) errs.page_count = ["Use a whole number of pages."];
    return errs;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setFieldErrors({});
    setChaptersError(null);
    const errs = clientErrors();
    const chapterData = chaptersTouched ? chaptersPayload(chapters) : null;
    if (chapterData && "error" in chapterData) setChaptersError(chapterData.error);
    if (Object.keys(errs).length || (chapterData && "error" in chapterData)) {
      setFieldErrors(errs);
      setError("Please fix the highlighted fields.");
      scrollToFirstError(formRef.current);
      return;
    }
    const cleanPrice = normalisePrice(price);
    setPrice(cleanPrice);

    const form = new FormData();
    form.append("title", title.trim());
    form.append("author_name", authorName.trim());
    form.append("price", cleanPrice);
    form.append("published", published);
    form.append("description", description);
    form.append("is_published", String(isPublished));
    form.append("in_stock", String(inStock));
    if (pageCount.trim()) form.append("page_count", pageCount.trim());
    if (sampleStart) form.append("sample_start_page", sampleStart);
    if (samplePages) form.append("sample_pages", samplePages);
    const aud = parseDuration(audioDuration);
    const vid = parseDuration(videoDuration);
    if (aud !== null) form.append("audio_duration", String(aud));
    if (vid !== null) form.append("video_duration", String(vid));
    if (videoMode === "link") form.append("video_url", videoUrl.trim());
    else if (files.video_file) form.append("video_url", ""); // an uploaded file replaces a link
    // Multipart has no lists: the chapters travel as one JSON field.
    if (chapterData) form.append("chapters", JSON.stringify(chapterData.chapters));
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

    setBusy(true);
    try {
      const saved = await upload.run((opts) =>
        uploadBook(form, editing ? book!.id : undefined, hasFiles(form) ? opts : { signal: opts.signal })
      );
      setSavedSnapshot(snapshot);
      setFiles({});
      onSaved(saved);
    } catch (err) {
      if (err instanceof UploadCancelled) {
        toast("Upload cancelled. Nothing was saved.");
      } else if (err instanceof ApiError) {
        setError(err.message);
        setFieldErrors(err.fieldErrors);
        scrollToFirstError(formRef.current);
      } else {
        setError("Something went wrong saving the book.");
        scrollToFirstError(formRef.current);
      }
    } finally {
      // Always release the button: after a successful edit the form stays
      // mounted and must be usable for the next save.
      setBusy(false);
    }
  }
  const perFile = fileProgress(sending, upload.progress);
  const uploading = busy && upload.progress !== null && sending.length > 0;

  const errs = (k: string) => fieldErrors[k];
  const err = (k: string) => <FieldError messages={fieldErrors[k]} />;

  const advancedHasData =
    chapters.length > 0 || sampleStart !== "1" || samplePages !== "5";
  const advancedHasError = Boolean(chaptersError) || ADVANCED_KEYS.some((k) => fieldErrors[k]);
  const advancedSummary = [
    Number(samplePages) > 0 ? `Sample: ${samplePages} pages from p. ${sampleStart}` : "No free sample",
    chapters.length ? `${chapters.length} chapter${chapters.length === 1 ? "" : "s"}` : null,
    pageCount ? `${pageCount} pages` : null,
    audioDuration ? `Audio ${audioDuration}` : null,
    videoDuration ? `Video ${videoDuration}` : null,
  ].filter(Boolean).join(" · ");

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-5">
      {error && (
        <div data-form-alert="" tabIndex={-1} className="outline-none">
          <Alert>{error}</Alert>
        </div>
      )}
      <RequiredNote />

      <Section title="Basics">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2" data-field="">
            <label className={label} htmlFor="title">Title *</label>
            <input id="title" className={input} value={title} required aria-invalid={errs("title") ? true : undefined}
              onChange={(e) => setTitle(e.target.value)} />
            {err("title")}
          </div>

          <div data-field="">
            <label className={label} htmlFor="author">Author *</label>
            <input id="author" className={input} value={authorName} required list="author-list"
              aria-invalid={errs("author_name") || errs("author") ? true : undefined}
              placeholder="Type a name (new authors are created)"
              onChange={(e) => setAuthorName(e.target.value)} />
            <datalist id="author-list">
              {authors.map((a) => <option key={a.id} value={a.name} />)}
            </datalist>
            {err("author")}
            {err("author_name")}
          </div>

          <PriceField id="price" value={price} onChange={setPrice} error={errs("price")} />

          <div data-field="">
            <label className={label} htmlFor="published">Published date *</label>
            <input id="published" type="date" className={input} value={published} required
              onChange={(e) => setPublished(e.target.value)} />
            {err("published")}
          </div>

          <div className="sm:col-span-2" data-field="">
            <label className={label} htmlFor="desc">Description</label>
            <textarea id="desc" className={`${input} min-h-24`} value={description}
              onChange={(e) => setDescription(e.target.value)} />
            {err("description")}
          </div>
        </div>
      </Section>

      <Section
        title="Content files"
        description="The cover is public. PDF, audio and video are private and streamed only to buyers."
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <FileField id="cover" text="Cover photo" accept="image/*" inputRef={coverRef}
            alreadyHas={Boolean(book?.cover_image)}
            hint={book?.cover_image ? undefined : COVER_FALLBACK_HINT}
            error={errs("cover_image")} progress={uploading ? perFile.cover_image : undefined}
            onFile={(f) => chooseFile("cover_image", f)} />
          <FileField id="pdf" text="PDF (read)" accept="application/pdf" inputRef={pdfRef}
            alreadyHas={book?.has_pdf} error={errs("pdf_file")} note={notes.pdf_file}
            progress={uploading ? perFile.pdf_file : undefined}
            onFile={(f) => chooseFile("pdf_file", f)} />
          <FileField id="audio" text="Audiobook (listen)" accept="audio/*" inputRef={audioRef}
            alreadyHas={book?.has_audio} error={errs("audio_file")} note={notes.audio_file}
            progress={uploading ? perFile.audio_file : undefined}
            onFile={(f) => chooseFile("audio_file", f)} />
          <div className="sm:col-span-2">
            <VideoSource
              idPrefix="bf"
              mode={videoMode}
              onMode={setVideoMode}
              url={videoUrl}
              onUrl={setVideoUrl}
              urlError={errs("video_url")}
              file={
                <FileField id="video" text="Video file (watch)" accept="video/*" inputRef={videoRef}
                  alreadyHas={book?.video_url ? false : book?.has_video} error={errs("video_file")}
                  note={notes.video_file} progress={uploading ? perFile.video_file : undefined}
                  onFile={(f) => chooseFile("video_file", f)} />
              }
              captions={
                <FileField id="captions" text="Captions (WebVTT .vtt)" accept=".vtt,text/vtt" inputRef={captionsRef}
                  alreadyHas={book?.has_captions} error={errs("video_captions")}
                  hint="Subtitles for the video; viewers turn them on with the CC button."
                  progress={uploading ? perFile.video_captions : undefined}
                  onFile={(f) => chooseFile("video_captions", f)} />
              }
            />
          </div>
        </div>
      </Section>

      <Section title="Visibility">
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300 sm:min-h-0">
            <input type="checkbox" className="h-4 w-4" checked={isPublished}
              onChange={(e) => setIsPublished(e.target.checked)} />
            Published (visible in the store)
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300 sm:min-h-0">
            <input type="checkbox" className="h-4 w-4" checked={inStock}
              onChange={(e) => setInStock(e.target.checked)} />
            Available for purchase
          </label>
        </div>
      </Section>

      <Disclosure
        title="Advanced (sample, chapters, lengths)"
        summary={advancedSummary}
        forceOpen={advancedHasData || advancedHasError}
      >
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div data-field="">
              <label className={label} htmlFor="sample-start">Free sample starts on page</label>
              <input id="sample-start" type="number" min={1} className={input} value={sampleStart}
                onChange={(e) => setSampleStart(e.target.value)} />
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Pick a strong opening, not the title or contents pages. Count pages as the PDF file does.
              </p>
              {err("sample_start_page")}
            </div>
            <div data-field="">
              <label className={label} htmlFor="sample-pages">Free sample length (pages)</label>
              <input id="sample-pages" type="number" min={0} max={50} className={input} value={samplePages}
                onChange={(e) => setSamplePages(e.target.value)} />
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">0 turns the sample off. It is never the whole book.</p>
              {err("sample_pages")}
            </div>
            <div data-field="">
              <label className={label} htmlFor="pages">Page count</label>
              <input id="pages" className={input} value={pageCount} inputMode="numeric"
                placeholder="Counted from the PDF" onChange={(e) => setPageCount(e.target.value)} />
              {err("page_count")}
            </div>
            <DurationField id="aud-dur" label="Audio length" value={audioDuration} onChange={setAudioDuration}
              error={errs("audio_duration")} />
            <DurationField id="vid-dur" label="Video length" value={videoDuration} onChange={setVideoDuration}
              error={errs("video_duration")} />
          </div>

          <div data-field="">
            <p className="mb-1 text-sm font-semibold text-zinc-800 dark:text-zinc-200">Chapters</p>
            <p className="mb-2 text-xs text-zinc-500 dark:text-zinc-400">
              Where each chapter starts in the PDF, the audiobook and the video. Readers get a chapter list,
              &ldquo;stop at the end of this chapter&rdquo;, practice questions after each chapter and read-along.
            </p>
            <ChaptersEditor
              rows={chapters}
              onChange={(rows) => {
                setChapters(rows);
                setChaptersTouched(true);
              }}
              error={
                <>
                  <FieldError messages={chaptersError} />
                  {err("chapters")}
                </>
              }
            />
          </div>
        </div>
      </Disclosure>

      <StickySaveBar dirty={dirty} uploading={uploading} progress={upload.pct} onCancel={upload.cancel}>
        <button type="submit" className={btnPrimary} disabled={busy}>
          {busy ? (
            <>
              <Spinner /> {uploading ? "Uploading…" : "Saving…"}
            </>
          ) : editing ? (
            "Save changes"
          ) : (
            "Create book"
          )}
        </button>
      </StickySaveBar>
    </form>
  );
}
