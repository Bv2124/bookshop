"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import {
  createAnnotation,
  createBookmark,
  deleteAnnotation,
  deleteBookmark,
  getBook,
  getProgress,
  listAnnotations,
  listBookmarks,
  paths,
  saveProgress,
  saveProgressKeepalive,
} from "@/lib/api";
import { useApiData } from "@/lib/useApiData";
import { track } from "@/lib/analytics";
import { useMediaSrc } from "@/lib/useMediaSrc";
import type { Annotation, AnnotationColor, Bookmark, Book } from "@/lib/types";
import { friendlyError } from "@/lib/errors";
import { muted, PageLoader } from "./ui";

// Point pdf.js at its worker (bundled with pdfjs-dist). Required for rendering.
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

type Theme = "light" | "sepia" | "dark";
type ViewMode = "single" | "scroll";
type Panel = "bookmarks" | "notes" | null;

const THEME_PAGE_FILTER: Record<Theme, string> = {
  light: "none",
  sepia: "sepia(0.5)",
  dark: "invert(0.9) hue-rotate(180deg)",
};
const THEME_BG: Record<Theme, string> = {
  light: "bg-zinc-200",
  sepia: "bg-[#f4ecd8]",
  dark: "bg-zinc-900",
};
const COLORS: AnnotationColor[] = ["yellow", "green", "blue", "pink"];
const COLOR_HEX: Record<AnnotationColor, string> = {
  yellow: "#fde68a",
  green: "#bbf7d0",
  blue: "#bfdbfe",
  pink: "#fbcfe8",
};
// Continuous mode mounts a real <Page> only this many pages either side of the
// current one; the rest are cheap placeholders (a 400-page PDF would otherwise
// mount 400 canvases and freeze phones).
const RENDER_WINDOW = 2;
// Placeholder size (PDF points at scale 1) until the first page reports its own.
const FALLBACK_PAGE_SIZE = { width: 612, height: 816 }; // 3:4 portrait
const ACTIVE_TOGGLE = "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900";
const IDLE_TOGGLE = "hover:bg-zinc-100 dark:hover:bg-zinc-800";

/** True when a key event comes from a field the user is typing into. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

const errorMessage = friendlyError;

/** Newest-wins insert keeping bookmarks ordered by page. */
const byPage = (a: Bookmark, b: Bookmark) => a.page - b.page;

export default function PdfReader({ bookId }: { bookId: number }) {
  // Cached by the book page, so the title is usually there at once.
  const { data: book } = useApiData<Book>(paths.book(bookId), () => getBook(bookId));
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(1.2);
  const [theme, setTheme] = useState<Theme>("light");
  const [viewMode, setViewMode] = useState<ViewMode>("single");
  const [panel, setPanel] = useState<Panel>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Autosave stays off until the saved position has loaded or the reader turns a
  // page: a failed load must not overwrite the real position with page 1.
  const [canSave, setCanSave] = useState(false);
  // Uncommitted text in the page box; null shows the current page.
  const [pageDraft, setPageDraft] = useState<string | null>(null);
  // Natural page size (scale 1), measured from the first rendered page.
  const [pageSize, setPageSize] = useState<{ width: number; height: number } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);

  // Draft highlight captured from a text selection.
  const [draft, setDraft] = useState<{ quoted_text: string; color: AnnotationColor; note: string } | null>(null);

  // A progress save still waiting out its debounce (see the autosave effect).
  const pendingProgress = useRef<{ last_page: number; percent: number } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Latest page for effects that must not re-run on every page turn.
  const pageRef = useRef(pageNumber);
  useEffect(() => {
    pageRef.current = pageNumber;
  }, [pageNumber]);

  // Short-lived signed ticket instead of the account token (see useMediaSrc).
  // The ticket request below and the reader data (progress, bookmarks, notes) in
  // the next effect all start in the same commit, so they run in parallel; a copy
  // saved for offline use is read from the device instead.
  const { src: pdfSrc, error: srcError, local, fallbackToNetwork } = useMediaSrc(bookId, "pdf");
  // Stable file descriptor so react-pdf doesn't refetch on every render. PDF.js
  // reads the URL once at load time, so the first ticket is the only one needed.
  const file = useMemo(() => (pdfSrc ? { url: pdfSrc } : null), [pdfSrc]);

  // Initial load: saved progress, bookmarks, annotations.
  useEffect(() => {
    track("read_start", { book: bookId });
    getProgress(bookId)
      .then((p) => {
        if (p.last_page > 0) setPageNumber(p.last_page);
        setCanSave(true);
      })
      .catch(() => {});
    listBookmarks(bookId).then(setBookmarks).catch(() => {});
    listAnnotations(bookId).then(setAnnotations).catch(() => {});
  }, [bookId]);

  // Debounced progress autosave whenever the current page changes.
  useEffect(() => {
    if (!canSave || numPages === 0) return;
    const percent = Math.round((pageNumber / numPages) * 100);
    // Fire-and-forget, debounced so only the page the reader settles on is sent
    // (latest wins); it never blocks the UI and a failure is silent.
    pendingProgress.current = { last_page: pageNumber, percent };
    const t = setTimeout(() => {
      pendingProgress.current = null;
      saveProgress(bookId, { last_page: pageNumber, percent }).catch(() => {});
    }, 800);
    return () => clearTimeout(t);
  }, [pageNumber, numPages, canSave, bookId]);

  // Closing or hiding the tab inside the debounce window: send it with keepalive.
  useEffect(() => {
    const flush = () => {
      const pending = pendingProgress.current;
      if (!pending) return;
      pendingProgress.current = null;
      saveProgressKeepalive(bookId, pending);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
    };
  }, [bookId]);

  const goTo = useCallback(
    (p: number) => {
      const clamped = Math.max(1, Math.min(p, numPages || 1));
      if (clamped !== pageRef.current) setCanSave(true);
      setPageNumber(clamped);
      if (viewMode === "scroll") {
        document
          .getElementById(`pdf-page-${clamped}`)
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [numPages, viewMode]
  );

  // Keyboard navigation (single-page mode). Arrow keys inside the note box or
  // the page-number field must move the caret, not turn the page.
  useEffect(() => {
    if (viewMode !== "single") return;
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (e.key === "ArrowRight") goTo(pageNumber + 1);
      else if (e.key === "ArrowLeft") goTo(pageNumber - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo, pageNumber, viewMode]);

  // In scroll mode, track the most-visible page via IntersectionObserver.
  // Every slot (rendered or placeholder) carries data-page, so tracking keeps
  // working while pages outside the render window are placeholders.
  useEffect(() => {
    if (viewMode !== "scroll" || numPages === 0) return;
    // Start at the page the reader was on, not at page 1.
    document.getElementById(`pdf-page-${pageRef.current}`)?.scrollIntoView({ block: "start" });
    // The callback only reports pages whose visibility changed, so remember all.
    const ratios = new Map<number, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const n = Number((e.target as HTMLElement).dataset.page);
          if (e.isIntersecting) ratios.set(n, e.intersectionRatio);
          else ratios.delete(n);
        }
        const [p] = [...ratios].sort((a, b) => b[1] - a[1])[0] ?? [0];
        if (!p) return;
        if (p !== pageRef.current) setCanSave(true);
        setPageNumber(p);
      },
      { root: scrollRef.current, threshold: [0.25, 0.5, 0.75] }
    );
    const nodes = scrollRef.current?.querySelectorAll("[data-page]") ?? [];
    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [viewMode, numPages]);

  function onDocumentLoad({ numPages }: { numPages: number }) {
    setNumPages(numPages);
    // Clamp the resumed page to the actual document length.
    setPageNumber((p) => Math.min(Math.max(1, p), numPages));
  }

  function onPageLoad({ originalWidth, originalHeight }: { originalWidth: number; originalHeight: number }) {
    if (!pageSize && originalWidth > 0 && originalHeight > 0) {
      setPageSize({ width: originalWidth, height: originalHeight });
    }
  }

  // Commit the page box on Enter/blur; an empty or invalid entry just resets it.
  function commitPageDraft() {
    if (pageDraft !== null) {
      const n = parseInt(pageDraft, 10);
      if (Number.isFinite(n)) goTo(n);
    }
    setPageDraft(null);
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) containerRef.current?.requestFullscreen?.();
    else document.exitFullscreen?.();
  }

  const currentBookmark = bookmarks.find((b) => b.page === pageNumber);

  // The bookmark button toggles: a second tap removes the bookmark instead of
  // adding a duplicate.
  async function toggleBookmark() {
    if (currentBookmark) return removeBookmark(currentBookmark.id);
    setActionError(null);
    // Optimistic: show the bookmark now under a temporary negative id, swap in the
    // server's copy on success, take it back out on failure.
    const temp: Bookmark = {
      id: -Date.now(),
      book: bookId,
      page: pageNumber,
      label: "",
      created_at: new Date().toISOString(),
    };
    setBookmarks((prev) => [...prev, temp].sort(byPage));
    try {
      const bm = await createBookmark({ book: bookId, page: pageNumber, label: "" });
      setBookmarks((prev) => prev.map((b) => (b.id === temp.id ? bm : b)));
    } catch (err) {
      setBookmarks((prev) => prev.filter((b) => b.id !== temp.id));
      setActionError(errorMessage(err, "Couldn't add the bookmark."));
    }
  }
  async function removeBookmark(id: number) {
    const removed = bookmarks.find((b) => b.id === id);
    if (!removed || id < 0) return; // unknown, or still being created
    setActionError(null);
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
    try {
      await deleteBookmark(id);
    } catch (err) {
      setBookmarks((prev) => [...prev, removed].sort(byPage));
      setActionError(errorMessage(err, "Couldn't remove the bookmark."));
    }
  }

  function captureSelection() {
    const text = window.getSelection()?.toString().trim() ?? "";
    setDraft({ quoted_text: text, color: "yellow", note: "" });
    setPanel("notes");
  }
  async function saveDraft() {
    if (!draft) return;
    setActionError(null);
    const saving = draft;
    const temp: Annotation = {
      id: -Date.now(),
      book: bookId,
      page: pageNumber,
      quoted_text: saving.quoted_text,
      note: saving.note,
      color: saving.color,
      created_at: new Date().toISOString(),
    };
    setAnnotations((prev) => [...prev, temp]);
    setDraft(null);
    try {
      const a = await createAnnotation({
        book: bookId,
        page: pageNumber,
        quoted_text: saving.quoted_text,
        note: saving.note,
        color: saving.color,
      });
      setAnnotations((prev) => prev.map((x) => (x.id === temp.id ? a : x)));
    } catch (err) {
      // Roll back and hand the draft back so the note isn't lost.
      setAnnotations((prev) => prev.filter((x) => x.id !== temp.id));
      setDraft((current) => current ?? saving);
      setActionError(errorMessage(err, "Couldn't save the note."));
    }
  }
  async function removeAnnotation(id: number) {
    const removed = annotations.find((a) => a.id === id);
    if (!removed || id < 0) return;
    setActionError(null);
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
    try {
      await deleteAnnotation(id);
    } catch (err) {
      setAnnotations((prev) => [...prev, removed].sort((a, b) => a.id - b.id));
      setActionError(errorMessage(err, "Couldn't delete the note."));
    }
  }

  const pageProps = {
    scale,
    renderTextLayer: true,
    renderAnnotationLayer: false,
    // 3x phone screens at high zoom would otherwise render enormous canvases.
    devicePixelRatio: typeof window === "undefined" ? 1 : Math.min(window.devicePixelRatio || 1, 2),
  };
  const base = pageSize ?? FALLBACK_PAGE_SIZE;
  const placeholderStyle = { width: base.width * scale, height: base.height * scale };

  return (
    <div ref={containerRef} className={`flex h-[calc(100vh-3.5rem)] flex-col ${THEME_BG[theme]}`}>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm">
        <Link href={`/books/${bookId}`} className="text-zinc-500 dark:text-zinc-400 hover:underline">
          ← {book?.title ?? "Back"}
        </Link>

        {book?.has_quiz && (
          <Link
            href={`/books/${bookId}/quiz`}
            className="text-xs text-zinc-500 underline-offset-2 hover:underline dark:text-zinc-400"
          >
            Take the quiz
          </Link>
        )}

        <div className="mx-2 h-5 w-px bg-zinc-200 dark:bg-zinc-800" />

        {/* Page nav */}
        <button onClick={() => goTo(pageNumber - 1)} className="rounded px-2 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800" disabled={pageNumber <= 1} aria-label="Previous page">
          ‹
        </button>
        <span className="tabular-nums text-zinc-600 dark:text-zinc-400">
          <input
            type="number"
            value={pageDraft ?? String(pageNumber)}
            min={1}
            max={numPages || 1}
            aria-label="Page number"
            onChange={(e) => setPageDraft(e.target.value)}
            onBlur={commitPageDraft}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitPageDraft();
              else if (e.key === "Escape") setPageDraft(null);
            }}
            className="w-12 rounded border border-zinc-300 dark:border-zinc-700 px-1 py-0.5 text-center"
          />{" "}
          / {numPages || "…"}
        </span>
        <button onClick={() => goTo(pageNumber + 1)} className="rounded px-2 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800" disabled={pageNumber >= numPages} aria-label="Next page">
          ›
        </button>

        <div className="mx-2 h-5 w-px bg-zinc-200 dark:bg-zinc-800" />

        {/* Zoom */}
        <button onClick={() => setScale((s) => Math.max(0.5, +(s - 0.2).toFixed(1)))} className="rounded px-2 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label="Zoom out" title="Zoom out">
          −
        </button>
        <span className="w-10 text-center text-zinc-600 dark:text-zinc-400">{Math.round(scale * 100)}%</span>
        <button onClick={() => setScale((s) => Math.min(3, +(s + 0.2).toFixed(1)))} className="rounded px-2 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label="Zoom in" title="Zoom in">
          +
        </button>

        <div className="mx-2 h-5 w-px bg-zinc-200 dark:bg-zinc-800" />

        {/* Theme */}
        <select value={theme} aria-label="Page theme" onChange={(e) => setTheme(e.target.value as Theme)} className="rounded border border-zinc-300 dark:border-zinc-700 px-2 py-1">
          <option value="light">Light</option>
          <option value="sepia">Sepia</option>
          <option value="dark">Dark</option>
        </select>

        {/* View mode */}
        <select value={viewMode} aria-label="View mode" onChange={(e) => setViewMode(e.target.value as ViewMode)} className="rounded border border-zinc-300 dark:border-zinc-700 px-2 py-1">
          <option value="single">Single page</option>
          <option value="scroll">Continuous</option>
        </select>

        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={captureSelection}
            className="rounded bg-amber-100 px-2 py-1 font-medium text-amber-800 hover:bg-amber-200 dark:bg-amber-900/40 dark:text-amber-200 dark:hover:bg-amber-900/60"
            title="Highlight the selected text"
            aria-label="Highlight the selected text"
          >
            <span aria-hidden="true">🖍</span> Highlight
          </button>
          <button
            onClick={toggleBookmark}
            className={`rounded px-2 py-1 ${currentBookmark ? ACTIVE_TOGGLE : IDLE_TOGGLE}`}
            title={currentBookmark ? "Remove the bookmark on this page" : "Bookmark this page"}
            aria-label={currentBookmark ? "Remove the bookmark on this page" : "Bookmark this page"}
            aria-pressed={!!currentBookmark}
          >
            <span aria-hidden="true">🔖</span>
          </button>
          <button onClick={() => setPanel(panel === "bookmarks" ? null : "bookmarks")} aria-pressed={panel === "bookmarks"} className={`rounded px-2 py-1 ${panel === "bookmarks" ? ACTIVE_TOGGLE : IDLE_TOGGLE}`}>
            Bookmarks
          </button>
          <button onClick={() => setPanel(panel === "notes" ? null : "notes")} aria-pressed={panel === "notes"} className={`rounded px-2 py-1 ${panel === "notes" ? ACTIVE_TOGGLE : IDLE_TOGGLE}`}>
            Notes
          </button>
          <button onClick={toggleFullscreen} className={`rounded px-2 py-1 ${IDLE_TOGGLE}`} title="Fullscreen" aria-label="Toggle fullscreen">
            <span aria-hidden="true">⛶</span>
          </button>
        </div>
      </div>

      {actionError && (
        <div role="alert" className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-3 py-1.5 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
          <span className="flex-1">{actionError}</span>
          <button onClick={() => setActionError(null)} className="rounded px-1 hover:bg-red-100 dark:hover:bg-red-900/60" aria-label="Dismiss error">
            ✕
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* Viewer */}
        <div ref={scrollRef} className="flex-1 overflow-auto p-4">
          <Document
            file={file}
            onLoadSuccess={onDocumentLoad}
            onLoadError={(e) => {
              // A broken offline copy (evicted, corrupt): read the streamed one instead.
              if (local) fallbackToNetwork();
              else setLoadError(e.message);
            }}
            loading={<PageLoader />}
            error={
              <div className="py-20 text-center text-red-600">
                {loadError ?? srcError ?? "Could not load this PDF."}
                <div className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
                  Make sure you own this book and a PDF has been uploaded.
                </div>
              </div>
            }
          >
            {numPages > 0 &&
              (viewMode === "single" ? (
                <div className="flex justify-center" style={{ filter: THEME_PAGE_FILTER[theme] }}>
                  <Page pageNumber={pageNumber} {...pageProps} onLoadSuccess={onPageLoad} className="shadow-lg" />
                </div>
              ) : (
                <div className="flex flex-col items-center gap-4" style={{ filter: THEME_PAGE_FILTER[theme] }}>
                  {Array.from({ length: numPages }, (_, i) => {
                    const n = i + 1;
                    return (
                      <div key={n} id={`pdf-page-${n}`} data-page={n}>
                        {Math.abs(n - pageNumber) <= RENDER_WINDOW ? (
                          <Page pageNumber={n} {...pageProps} onLoadSuccess={onPageLoad} className="shadow-lg" />
                        ) : (
                          <div style={placeholderStyle} className="bg-white shadow-lg" aria-hidden="true" />
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
          </Document>
        </div>

        {/* Side panel */}
        {panel && (
          <aside className="w-72 shrink-0 overflow-auto border-l border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-4">
            {panel === "bookmarks" && (
              <BookmarksPanel bookmarks={bookmarks} onJump={goTo} onRemove={removeBookmark} />
            )}
            {panel === "notes" && (
              <NotesPanel
                annotations={annotations}
                draft={draft}
                setDraft={setDraft}
                onSaveDraft={saveDraft}
                onJump={goTo}
                onRemove={removeAnnotation}
              />
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

function BookmarksPanel({
  bookmarks,
  onJump,
  onRemove,
}: {
  bookmarks: Bookmark[];
  onJump: (p: number) => void;
  onRemove: (id: number) => void;
}) {
  return (
    <div>
      <h3 className="mb-3 font-semibold text-zinc-900 dark:text-zinc-100">Bookmarks</h3>
      {bookmarks.length === 0 ? (
        <p className={`text-sm ${muted}`}>No bookmarks yet. Tap 🔖 to add one.</p>
      ) : (
        <ul className="space-y-1">
          {bookmarks.map((b) => (
            <li key={b.id} className="flex items-center justify-between rounded px-2 py-1 hover:bg-zinc-50 dark:hover:bg-zinc-800/60">
              <button onClick={() => onJump(b.page)} className="text-sm text-zinc-700 dark:text-zinc-300 hover:underline">
                Page {b.page}
              </button>
              <button onClick={() => onRemove(b.id)} className="text-xs text-red-500 hover:text-red-700" aria-label={`Remove bookmark on page ${b.page}`}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NotesPanel({
  annotations,
  draft,
  setDraft,
  onSaveDraft,
  onJump,
  onRemove,
}: {
  annotations: Annotation[];
  draft: { quoted_text: string; color: AnnotationColor; note: string } | null;
  setDraft: (d: { quoted_text: string; color: AnnotationColor; note: string } | null) => void;
  onSaveDraft: () => void;
  onJump: (p: number) => void;
  onRemove: (id: number) => void;
}) {
  return (
    <div>
      <h3 className="mb-3 font-semibold text-zinc-900 dark:text-zinc-100">Highlights & notes</h3>

      {draft && (
        <div className="mb-4 rounded-md border border-zinc-200 dark:border-zinc-800 p-3">
          {draft.quoted_text ? (
            <p className="mb-2 line-clamp-3 border-l-2 border-amber-400 pl-2 text-sm italic text-zinc-600 dark:text-zinc-400">
              “{draft.quoted_text}”
            </p>
          ) : (
            <p className={`mb-2 text-xs ${muted}`}>
              Tip: select text in the page first to quote it.
            </p>
          )}
          <textarea
            value={draft.note}
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            placeholder="Add a note…"
            aria-label="Note"
            rows={2}
            className="w-full rounded border border-zinc-300 dark:border-zinc-700 p-2 text-sm"
          />
          <div className="mt-2 flex items-center gap-1">
            {COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setDraft({ ...draft, color: c })}
                className={`h-5 w-5 rounded-full ${draft.color === c ? "ring-2 ring-zinc-900 dark:ring-zinc-100" : ""}`}
                style={{ backgroundColor: COLOR_HEX[c] }}
                aria-label={`${c} highlight`}
                aria-pressed={draft.color === c}
              />
            ))}
            <button onClick={onSaveDraft} className="ml-auto rounded bg-zinc-900 px-2 py-1 text-xs text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white">
              Save
            </button>
            <button onClick={() => setDraft(null)} className="rounded px-2 py-1 text-xs text-zinc-500 dark:text-zinc-400">
              Cancel
            </button>
          </div>
        </div>
      )}

      {annotations.length === 0 ? (
        <p className={`text-sm ${muted}`}>No notes yet. Select text and tap 🖍 Highlight.</p>
      ) : (
        <ul className="space-y-2">
          {annotations.map((a) => (
            <li key={a.id} className="rounded-md p-2" style={{ backgroundColor: COLOR_HEX[a.color] }}>
              <div className="flex items-start justify-between gap-2">
                <button onClick={() => onJump(a.page)} className="text-xs font-medium text-zinc-700 hover:underline">
                  Page {a.page}
                </button>
                <button onClick={() => onRemove(a.id)} className="text-xs text-zinc-600 hover:text-red-700" aria-label={`Delete note on page ${a.page}`}>
                  ✕
                </button>
              </div>
              {a.quoted_text && <p className="mt-1 text-sm italic text-zinc-700">“{a.quoted_text}”</p>}
              {a.note && <p className="mt-1 text-sm text-zinc-800">{a.note}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
