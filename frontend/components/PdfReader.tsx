"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, TouchEvent as ReactTouchEvent, WheelEvent as ReactWheelEvent } from "react";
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
import FormatSwitcher from "./media/FormatSwitcher";
import FinishCard from "./media/FinishCard";
import { toast } from "@/lib/toast";
import { clock, readingPace, timeLeftLabel } from "@/lib/bookProgress";
import { addActiveSeconds } from "@/lib/activeTime";
import { chapterIndexAt, chaptersIn, pageAtTime, syncAnchors, timeAtPage } from "@/lib/chapters";
import type { LocatedChapter } from "@/lib/chapters";
import { useAudio } from "./media/AudioProvider";
import { quickChecksEnabled, setQuickChecksEnabled, useQuickChecksEnabled } from "@/lib/quickChecks";
import { nextSpreadStart, pageSlot, prevSpreadStart, spreadOf, spreadStart } from "@/lib/bookSpread";
import { ChapterList, CheckpointCard, GoalChip } from "./media/LearningKit";

// Point pdf.js at its worker (bundled with pdfjs-dist). Required for rendering.
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

type Theme = "light" | "sepia" | "dark";
type ViewMode = "single" | "book" | "scroll";
type Panel = "contents" | "bookmarks" | "notes" | null;
/** The parts of a pdf.js document the reader uses (react-pdf hands over the full proxy). */
type OutlineNode = { title: string; dest: string | unknown[] | null; items: OutlineNode[] };
type PdfDoc = {
  numPages: number;
  getOutline(): Promise<OutlineNode[] | null>;
  getDestination(id: string): Promise<unknown[] | null>;
  getPageIndex(ref: unknown): Promise<number>;
};
/** A page turn in progress: which page is leaving, and how it leaves. */
type Turn = { from: number; dir: "next" | "prev" | "jump"; id: number };
type Draft = { quoted_text: string; color: AnnotationColor; note: string };

const THEMES: { id: Theme; label: string; swatch: string }[] = [
  { id: "light", label: "Light", swatch: "#ffffff" },
  { id: "sepia", label: "Sepia", swatch: "#f1e4c6" },
  { id: "dark", label: "Dark", swatch: "#27272a" },
];
// Applied to each rendered page only (not its shadow, which would invert too).
const THEME_PAGE_FILTER: Record<Theme, string> = {
  light: "none",
  sepia: "sepia(0.5)",
  dark: "invert(0.9) hue-rotate(180deg)",
};
// Paper colour shown behind a page while its canvas is still drawing.
const THEME_LEAF_BG: Record<Theme, string> = {
  light: "#ffffff",
  sepia: "#f8f0de",
  dark: "#1d1d20",
};
const THEME_BG: Record<Theme, string> = {
  light: "bg-zinc-200/70 dark:bg-zinc-800",
  sepia: "bg-[#eadfc4]",
  dark: "bg-zinc-950",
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
// Length of the page-turn animation; keep in step with --turn-ms in globals.css.
const TURN_MS = 600;
// The two-page turn goes in two halves (the leaf lifts, then lands); keep in
// step with .book-stage --turn-ms in globals.css.
const BOOK_TURN_MS = 820;
// Below this viewer width two pages would be too small to read: show one.
const BOOK_MIN_WIDTH = 760;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 3;
const PREFS_KEY = "vaasi.reader.prefs";
const HINT_KEY = "vaasi.reader.hintSeen";

const BTN_BASE =
  "inline-flex min-h-10 min-w-10 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm transition-all duration-200 active:scale-95 disabled:pointer-events-none disabled:opacity-40";
const BTN_IDLE = "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800";
const BTN_ACTIVE = "bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white";
const BTN = `${BTN_BASE} ${BTN_IDLE}`;
/** Toolbar button classes; only one colour set at a time, so none fight. */
const btn = (active = false, extra = "") => `${BTN_BASE} ${active ? BTN_ACTIVE : BTN_IDLE} ${extra}`;

const ICONS = {
  back: "M19 12H5M12 19l-7-7 7-7",
  prev: "M15 18l-6-6 6-6",
  next: "M9 18l6-6-6-6",
  bookmark: "M6 3h12v18l-6-4-6 4z",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  note: "M4 4h16v12H8l-4 4z",
  highlight: "M9 11l-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 01-2.8 0l-5.2-5.2a2 2 0 010-2.8L14 4",
  expand: "M8 3H5a2 2 0 00-2 2v3M21 8V5a2 2 0 00-2-2h-3M3 16v3a2 2 0 002 2h3M16 21h3a2 2 0 002-2v-3",
  shrink: "M8 3v3a2 2 0 01-2 2H3M21 8h-3a2 2 0 01-2-2V3M3 16h3a2 2 0 012 2v3M16 21v-3a2 2 0 012-2h3",
  single: "M7 3h10a1 1 0 011 1v16a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1z",
  scroll: "M6 3h12v6H6zM6 13h12v8H6z",
  minus: "M5 12h14",
  plus: "M12 5v14M5 12h14",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  keyboard: "M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10",
  close: "M18 6L6 18M6 6l12 12",
  toc: "M4 6h16M4 12h10M4 18h13",
  book: "M2 5.5c3-1.2 7-1.2 10 .8 3-2 7-2 10-.8v13c-3-1.2-7-1.2-10 .8-3-2-7-2-10-.8zM12 6.3v13.5",
  curl: "M5 3h9l5 5v13H5zM14 3v5h5",
  headphones: "M3 14v-2a9 9 0 0118 0v2M3 14h3v6H4a1 1 0 01-1-1zM21 14h-3v6h2a1 1 0 001-1z",
  pill: "M6 8h12a4 4 0 010 8H6a4 4 0 010-8zM8 12h8",
  quiz: "M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.2a2.6 2.6 0 015 .9c0 1.7-2.5 2.2-2.5 3.6M12 16.8h.01",
} as const;

function Icon({ name, className = "h-[18px] w-[18px]", fill = false }: { name: keyof typeof ICONS; className?: string; fill?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={fill ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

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

/** Touch-first device (phone, tablet): page-turn tap zones make sense there. */
function coarsePointer(): boolean {
  return window.matchMedia?.("(pointer: coarse)").matches ?? false;
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const errorMessage = friendlyError;

type PaceLog = { last: number | null; gaps: number[] };
/** Notes a page change and returns the reading pace so far (seconds per page). */
function logPageTurn(log: PaceLog): number | null {
  const t = Date.now();
  if (log.last !== null) log.gaps = [...log.gaps.slice(-29), (t - log.last) / 1000];
  log.last = t;
  return readingPace(log.gaps);
}

/** Audio and video moments share the bookmark and note lists: the reader shows the PDF ones. */
const onPaper = (x: { medium?: string }) => !x.medium || x.medium === "pdf";

/** The PDF's own table of contents (first level), as chapters located by page. */
async function readOutline(pdf: PdfDoc): Promise<LocatedChapter[]> {
  let nodes = (await pdf.getOutline().catch(() => null)) ?? [];
  // Often a top entry is the book itself, with the chapters beneath it (and a few extras such as
  // "How to share" beside it). When a node holds more entries than the top level, lift its
  // children up so the chapters become the contents.
  const most = Math.max(0, ...nodes.map((n) => n.items?.length ?? 0));
  if (most > nodes.length) nodes = nodes.flatMap((n) => (n.items?.length ? n.items : [n]));
  const out: LocatedChapter[] = [];
  for (const node of nodes.slice(0, 80)) {
    try {
      const dest = typeof node.dest === "string" ? await pdf.getDestination(node.dest) : node.dest;
      if (!dest || !dest[0]) continue;
      const page = (await pdf.getPageIndex(dest[0])) + 1;
      out.push({ id: -(out.length + 1), title: node.title, position: out.length, page, audio_start: null, video_start: null, start: page, index: 0 });
    } catch {
      // An entry pointing nowhere: leave it out.
    }
  }
  return out.sort((a, b) => a.start - b.start).map((c, index) => ({ ...c, index }));
}

/** Newest-wins insert keeping bookmarks ordered by page. */
const byPage = (a: Bookmark, b: Bookmark) => a.page - b.page;

type Prefs = { theme: Theme; viewMode: ViewMode; zoom: number | null; motion: boolean; pagePill: boolean };
function readPrefs(): Prefs {
  // First visit on a wide screen opens like a real book: two facing pages.
  const wide = typeof window !== "undefined" && window.innerWidth >= 1100;
  const prefs: Prefs = { theme: "light", viewMode: wide ? "book" : "single", zoom: null, motion: true, pagePill: true };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}");
    if (THEMES.some((t) => t.id === raw.theme)) prefs.theme = raw.theme;
    if (raw.viewMode === "single" || raw.viewMode === "book" || raw.viewMode === "scroll") prefs.viewMode = raw.viewMode;
    if (typeof raw.zoom === "number") prefs.zoom = clamp(raw.zoom, MIN_ZOOM, MAX_ZOOM);
    if (typeof raw.motion === "boolean") prefs.motion = raw.motion;
    if (typeof raw.pagePill === "boolean") prefs.pagePill = raw.pagePill;
  } catch {
    // Private mode or a corrupt value: defaults.
  }
  return prefs;
}

function markHintSeen() {
  try {
    localStorage.setItem(HINT_KEY, "1");
  } catch {
    // Not stored: the tip shows again next time, which is harmless.
  }
}

function hintSeen(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) === "1";
  } catch {
    return true;
  }
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

export default function PdfReader({ bookId }: { bookId: number }) {
  // Cached by the book page, so the title is usually there at once.
  const { data: book } = useApiData<Book>(paths.book(bookId), () => getBook(bookId));
  // The app-wide audiobook engine, for read-along.
  const audio = useAudio();
  // The reader is client-only (ssr: false), so saved preferences can seed state.
  const [initialPrefs] = useState(readPrefs);
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  // null = fit the page to the window; a number = the reader picked a zoom.
  const [zoom, setZoom] = useState<number | null>(initialPrefs.zoom);
  const [theme, setTheme] = useState<Theme>(initialPrefs.theme);
  const [viewMode, setViewMode] = useState<ViewMode>(initialPrefs.viewMode);
  const [panel, setPanel] = useState<Panel>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Autosave stays off until the saved position has loaded or the reader turns a
  // page: a failed load must not overwrite the real position with page 1.
  const [canSave, setCanSave] = useState(false);
  // Uncommitted text in the page box; null shows the current page.
  const [pageDraft, setPageDraft] = useState<string | null>(null);
  // Page under the progress slider while it is being dragged.
  const [scrub, setScrub] = useState<number | null>(null);
  // Natural page size (scale 1), measured from the first rendered page.
  const [pageSize, setPageSize] = useState<{ width: number; height: number } | null>(null);
  const [viewer, setViewer] = useState({ w: 0, h: 0 });
  const [actionError, setActionError] = useState<string | null>(null);
  // Page-turn animations (the reader can switch them off; reduced motion always does).
  const [motion, setMotion] = useState(initialPrefs.motion);
  // The "Pages n of m" pill that flashes after each turn (the reader can hide it).
  const [pagePill, setPagePill] = useState(initialPrefs.pagePill);
  // End-of-chapter quick checks (shared with the audio and video players).
  const quickChecks = useQuickChecksEnabled();
  // What is actually shown: two pages only when there is room for them.
  const mode: ViewMode = viewMode === "book" && viewer.w > 0 && viewer.w < BOOK_MIN_WIDTH ? "single" : viewMode;
  const bookTooNarrow = viewMode === "book" && mode !== "book";

  const [turn, setTurn] = useState<Turn | null>(null);
  // Bumped on every page turn so the "Page n of m" toast replays.
  const [flash, setFlash] = useState(0);
  const [showHint, setShowHint] = useState(() => !hintSeen());
  const [showHelp, setShowHelp] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  // The finish card shows once per visit, not on every return to the last page.
  const celebrated = useRef(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // "Aa" popover holding the display settings (theme, layout, zoom, toggles).
  const [displayOpen, setDisplayOpen] = useState(false);
  const displayRef = useRef<HTMLDivElement>(null);
  // "Back on page N · Start over", shown for a few seconds after a resume.
  const [resumedAt, setResumedAt] = useState<number | null>(null);
  // Consecutive failed progress saves; 2+ shows "Not synced, retrying".
  const [syncFails, setSyncFails] = useState(0);
  const [retryTick, setRetryTick] = useState(0);
  // Deletes waiting out their Undo toast (key -> commit now).
  const pendingDeletes = useRef(new Map<string, () => void>());

  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);

  // Draft highlight captured from a text selection.
  const [draft, setDraft] = useState<Draft | null>(null);

  // A progress save still waiting out its debounce (see the autosave effect).
  const pendingProgress = useRef<{ last_page: number; percent: number } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const touchStart = useRef<{ x: number; y: number; t: number } | null>(null);
  const wheel = useRef({ acc: 0, lockedUntil: 0 });
  // Time between page turns this session, for the "about N min left" estimate.
  const paceLog = useRef<PaceLog>({ last: null, gaps: [] });
  const [pace, setPace] = useState<number | null>(null);
  // Latest page for handlers and effects that must not re-run on every turn.
  const pageRef = useRef(pageNumber);
  useEffect(() => {
    pageRef.current = pageNumber;
  }, [pageNumber]);

  // Chapters: the book's own list (by page), else the PDF's outline.
  const [outline, setOutline] = useState<LocatedChapter[]>([]);
  const [checkpointChapter, setCheckpointChapter] = useState<number | null>(null);
  const bookChapters = useMemo(() => chaptersIn(book?.chapters, "page"), [book]);
  const contents = bookChapters.length > 0 ? bookChapters : outline;
  const chapterIdx = chapterIndexAt(contents, pageNumber);
  const currentChapter = contents[chapterIdx];

  // Read-along: the audiobook narrates and the pages follow it.
  const [readAlong, setReadAlong] = useState(false);
  const readAlongOn = readAlong && audio.bookId === bookId;
  const audioDuration = audio.bookId === bookId ? audio.duration : 0;
  const anchors = useMemo(() => syncAnchors(book?.chapters, audioDuration, numPages), [book, audioDuration, numPages]);
  const pendingStart = useRef(false);
  const lastAudioPage = useRef(0);
  // Last sign of a reader at work (a turn, a key, a tap) for the daily-goal time.
  const lastActive = useRef(0);
  const audioPlaying = useRef(false);
  const readDone = useRef(false);
  const goToRef = useRef<((p: number, opts?: { fromAudio?: boolean }) => void) | null>(null);
  const pageChangedRef = useRef<((from: number, to: number) => void) | null>(null);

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
        if (p.last_page > 1) setResumedAt(p.last_page);
        setCanSave(true);
      })
      .catch(() => {});
    listBookmarks(bookId).then((list) => setBookmarks(list.filter(onPaper))).catch(() => {});
    listAnnotations(bookId).then((list) => setAnnotations(list.filter(onPaper))).catch(() => {});
  }, [bookId]);

  // Remember theme, layout and zoom for next time.
  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ theme, viewMode, zoom, motion, pagePill }));
    } catch {
      // Storage full or blocked: preferences just aren't kept.
    }
  }, [theme, viewMode, zoom, motion, pagePill]);

  // Debounced progress autosave whenever the current page changes.
  useEffect(() => {
    if (!canSave || numPages === 0) return;
    // In the book view both facing pages count as read.
    const seen = mode === "book" ? spreadOf(pageNumber, numPages).at(-1) ?? pageNumber : pageNumber;
    const percent = Math.round((seen / numPages) * 100);
    // Fire-and-forget, debounced so only the page the reader settles on is sent
    // (latest wins); it never blocks the UI and a failure is silent.
    pendingProgress.current = { last_page: pageNumber, percent };
    let retry: ReturnType<typeof setTimeout> | undefined;
    const t = setTimeout(() => {
      pendingProgress.current = null;
      saveProgress(bookId, { last_page: pageNumber, percent })
        .then(() => setSyncFails(0))
        .catch(() => {
          // Not silent any more: count it, and try again in a little while.
          setSyncFails((n) => n + 1);
          retry = setTimeout(() => setRetryTick((n) => n + 1), 10_000);
        });
    }, 800);
    return () => {
      clearTimeout(t);
      clearTimeout(retry);
    };
  }, [pageNumber, numPages, canSave, bookId, mode, retryTick]);

  // Leaving the reader inside an Undo window: the delete still happens.
  useEffect(() => {
    const pending = pendingDeletes.current;
    return () => {
      pending.forEach((commit) => commit());
      pending.clear();
    };
  }, []);

  // The resume notice steps aside after a few seconds, like the players'.
  useEffect(() => {
    if (resumedAt === null) return;
    const t = setTimeout(() => setResumedAt(null), 7000);
    return () => clearTimeout(t);
  }, [resumedAt]);

  // The display popover closes on a click outside it.
  useEffect(() => {
    if (!displayOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!displayRef.current?.contains(e.target as Node)) setDisplayOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [displayOpen]);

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

  // The turn animation's outgoing page unmounts once the animation is over.
  useEffect(() => {
    if (!turn) return;
    const t = setTimeout(() => setTurn(null), (mode === "book" ? BOOK_TURN_MS : TURN_MS) + 40);
    return () => clearTimeout(t);
  }, [turn, mode]);

  // Transient overlays dismiss themselves.
  useEffect(() => {
    if (!showHint) return;
    const t = setTimeout(() => {
      setShowHint(false);
      markHintSeen();
    }, 9000);
    return () => clearTimeout(t);
  }, [showHint]);

  // Measure the viewer so "fit" can size the page to it.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      // Ignore sub-pixel jitter: every size change re-renders the page canvases.
      setViewer((v) => (Math.abs(v.w - width) < 4 && Math.abs(v.h - height) < 4 ? v : { w: width, h: height }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // In scroll mode, track the most-visible page via IntersectionObserver.
  // Every slot (rendered or placeholder) carries data-page, so tracking keeps
  // working while pages outside the render window are placeholders.
  useEffect(() => {
    if (viewMode !== "scroll" || numPages === 0) return;
    // Start at the page the reader was on, not at page 1.
    scrollToPage(pageRef.current, false);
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
        if (p !== pageRef.current) {
          pageChangedRef.current?.(pageRef.current, p);
          setCanSave(true);
          if (p === numPages && numPages > 1) finishOnce();
          setPace(logPageTurn(paceLog.current));
        }
        setPageNumber(p);
      },
      { root: scrollRef.current, threshold: [0.25, 0.5, 0.75] }
    );
    const nodes = scrollRef.current?.querySelectorAll("[data-page]") ?? [];
    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [viewMode, numPages]);

  /** Continuous mode: bring a page to the top of the viewer. Scrolls only the
   *  viewer (scrollIntoView would also scroll the window down to the site footer). */
  function scrollToPage(n: number, smooth: boolean) {
    const root = scrollRef.current;
    const slot = document.getElementById(`pdf-page-${n}`);
    if (!root || !slot) return;
    const top = slot.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - 16;
    root.scrollTo({ top, behavior: smooth && !prefersReducedMotion() ? "smooth" : "auto" });
  }

  /** The end-of-book card, once per visit. */
  function finishOnce() {
    if (celebrated.current) return;
    celebrated.current = true;
    setCelebrate(true);
  }

  function dismissHint() {
    setShowHint(false);
    markHintSeen();
  }

  /** A little shake when the reader tries to turn past either end of the book. */
  function bumpEdge(dir: 1 | -1) {
    if (!stageRef.current || prefersReducedMotion()) return;
    stageRef.current.animate(
      [
        { transform: "translateX(0)" },
        { transform: `translateX(${-10 * dir}px)` },
        { transform: `translateX(${6 * dir}px)` },
        { transform: `translateX(${-3 * dir}px)` },
        { transform: "translateX(0)" },
      ],
      { duration: 380, easing: "ease-out" }
    );
  }

  /** Whether landing on ``p`` puts the last page on screen (in the book view the
   *  last page can be the right-hand half of the spread that starts at ``p``). */
  function showsLastPage(p: number) {
    if (numPages <= 1) return false;
    return mode === "book" ? spreadOf(p, numPages).includes(numPages) : p === numPages;
  }

  /** Bookkeeping for every page change: active time, chapter ends, the finish. */
  function pageChanged(from: number, to: number) {
    lastActive.current = Date.now();
    if (showsLastPage(to) && !readDone.current) {
      readDone.current = true;
      track("read_complete", { book: bookId });
    }
    const a = chapterIndexAt(bookChapters, from);
    const b = chapterIndexAt(bookChapters, to);
    // A step forward of one page (or one spread) that crosses into the next chapter.
    if (to > from && to - from <= 2 && a >= 0 && b === a + 1) {
      track("chapter_complete", { book: bookId, chapter: bookChapters[a].id, format: "read" });
      if (book?.has_quiz && quickChecksEnabled()) setCheckpointChapter(bookChapters[a].id);
    }
  }

  function goTo(p: number, opts: { land?: "top" | "bottom"; fromAudio?: boolean } = {}) {
    const spreads = mode === "book" && numPages > 0;
    // In the book view a page is shown with its facing page: the spread's first
    // page stands for both.
    const from = spreads ? spreadStart(pageRef.current, numPages) : pageRef.current;
    const clamped = clamp(Math.round(p), 1, numPages || 1);
    const target = spreads ? spreadStart(clamped, numPages) : clamped;
    if (showHint) dismissHint();
    if (target !== from) {
      pageChanged(from, target);
      // Turning a page by hand during read-along moves the narration with it.
      if (readAlongOn && !opts.fromAudio && anchors.length > 1) {
        lastAudioPage.current = clamped;
        audio.seek(timeAtPage(target, anchors));
      }
    }

    if (mode === "scroll") {
      if (clamped !== from) setCanSave(true);
      setPageNumber(clamped);
      scrollToPage(clamped, true);
      return;
    }

    if (target === from) {
      if (p < 1 || p > numPages) bumpEdge(p > from ? 1 : -1);
      return;
    }
    // Updated now, not after the render, so quick repeat presses count from here.
    pageRef.current = target;
    setCanSave(true);
    const dir: Turn["dir"] = spreads
      ? target === nextSpreadStart(from, numPages)
        ? "next"
        : target === prevSpreadStart(from, numPages)
          ? "prev"
          : "jump"
      : target - from === 1
        ? "next"
        : target - from === -1
          ? "prev"
          : "jump";
    setTurn(motion && !prefersReducedMotion() ? { from, dir, id: Date.now() } : null);
    setPageNumber(target);
    setFlash((f) => f + 1);
    setPace(logPageTurn(paceLog.current));
    if (showsLastPage(target)) finishOnce();
    // A zoomed page scrolls inside the viewer: start the new one at its top (or
    // its bottom when the reader scrolled backwards into it).
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTo({ top: opts.land === "bottom" ? el.scrollHeight : 0 });
    });
  }

  /** Next / previous page, or the next / previous spread in the book view. */
  function step(dir: 1 | -1) {
    const cur = pageRef.current;
    if (mode === "book" && numPages > 0) {
      const to = dir > 0 ? nextSpreadStart(cur, numPages) : prevSpreadStart(cur, numPages);
      goTo(to ?? (dir > 0 ? numPages + 1 : 0)); // past either end: the edge bump
      return;
    }
    goTo(cur + dir);
  }

  useEffect(() => {
    goToRef.current = goTo;
    pageChangedRef.current = pageChanged;
    audioPlaying.current = audio.playing && audio.bookId === bookId;
  });

  // Read-along: follow the narration. Only a change in the narrated page moves
  // the book, so a reader who flips ahead isn't dragged straight back.
  useEffect(() => {
    const el = audio.audioRef.current;
    if (!readAlongOn || !el || anchors.length < 2) return;
    const onTime = () => {
      // Until the narration has been started at this page, its position is stale.
      if (pendingStart.current) return;
      const p = pageAtTime(el.currentTime, anchors);
      if (p === lastAudioPage.current) return;
      lastAudioPage.current = p;
      if (p !== pageRef.current) goToRef.current?.(p, { fromAudio: true });
    };
    el.addEventListener("timeupdate", onTime);
    return () => el.removeEventListener("timeupdate", onTime);
  }, [readAlongOn, anchors, audio.audioRef]);

  // Read-along start: once the audiobook is ready, start it at the page on screen.
  // (A beat later, so the engine's own resume-to-saved-position runs first.)
  const audioReady = readAlongOn && audio.ready && audioDuration > 0 && numPages > 0;
  // Latest engine calls and anchors, so the start below isn't re-scheduled (and
  // cancelled) by every re-render while the narration loads.
  const startWith = useRef({ seek: audio.seek, play: audio.play, anchors });
  useEffect(() => {
    startWith.current = { seek: audio.seek, play: audio.play, anchors };
  });
  useEffect(() => {
    if (!audioReady || !pendingStart.current) return;
    const t = setTimeout(() => {
      pendingStart.current = false;
      const { seek, play, anchors: points } = startWith.current;
      const at = timeAtPage(pageRef.current, points);
      lastAudioPage.current = pageAtTime(at, points);
      seek(at);
      play();
    }, 60);
    return () => clearTimeout(t);
  }, [audioReady]);

  // Daily-goal time: 15 s at a time while the tab is visible and the reader was
  // active in the last 3 minutes (read-along time is counted by the audio).
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== "visible" || audioPlaying.current) return;
      if (Date.now() - lastActive.current > 3 * 60_000) return;
      addActiveSeconds(bookId, 15);
    }, 15_000);
    return () => clearInterval(t);
  }, [bookId]);

  function toggleReadAlong() {
    if (readAlongOn) {
      setReadAlong(false);
      audio.pause();
      track("read_along", { book: bookId, action: "stop" });
      return;
    }
    track("read_along", { book: bookId, action: "start" });
    pendingStart.current = true;
    lastAudioPage.current = pageRef.current;
    lastActive.current = Date.now();
    setReadAlong(true);
    audio.load(bookId);
  }

  // Keyboard shortcuts. Keys typed into the note box, the page-number field or
  // the progress slider belong to those controls. Re-subscribed every render so
  // the handler always sees the latest state.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      lastActive.current = Date.now();
      const paged = mode !== "scroll";
      switch (e.key) {
        case "ArrowRight":
          step(1);
          break;
        case "ArrowLeft":
          step(-1);
          break;
        case "PageDown":
          if (!paged) return;
          step(1);
          break;
        case "PageUp":
          if (!paged) return;
          step(-1);
          break;
        case "d":
          changeViewMode(viewMode === "book" ? "single" : "book");
          break;
        case "t":
          setMotion((m) => !m);
          break;
        case "p":
          setPagePill((v) => !v);
          break;
        case "q":
          if (!book?.has_quiz) return;
          setQuickChecksEnabled(!quickChecks);
          break;
        case "Home":
          goTo(1);
          break;
        case "End":
          goTo(numPages);
          break;
        case "b":
          toggleBookmark();
          break;
        case "f":
          toggleFullscreen();
          break;
        case "+":
        case "=":
          zoomBy(0.1);
          break;
        case "-":
          zoomBy(-0.1);
          break;
        case "0":
          setZoom(null);
          break;
        case "?":
          setShowHelp((s) => !s);
          break;
        case "Escape":
          if (displayOpen) setDisplayOpen(false);
          else if (celebrate) setCelebrate(false);
          else if (showHelp) setShowHelp(false);
          else if (panel) setPanel(null);
          else return;
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function onDocumentLoad(pdf: PdfDoc) {
    const { numPages } = pdf;
    lastActive.current = Date.now();
    void readOutline(pdf).then(setOutline);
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

  function commitScrub() {
    if (scrub !== null) goTo(scrub);
    setScrub(null);
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) containerRef.current?.requestFullscreen?.();
    else document.exitFullscreen?.();
  }

  function changeViewMode(mode: ViewMode) {
    setTurn(null);
    setViewMode(mode);
  }

  // Swipe left / right to turn pages on touch screens. Skipped while the page is
  // zoomed wider than the viewer (the swipe is a pan then) or text is selected.
  function onTouchStart(e: ReactTouchEvent<HTMLDivElement>) {
    if (e.touches.length !== 1) {
      touchStart.current = null;
      return;
    }
    const t = e.touches[0];
    touchStart.current = { x: t.clientX, y: t.clientY, t: Date.now() };
  }
  function onTouchEnd(e: ReactTouchEvent<HTMLDivElement>) {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || mode === "scroll") return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    // A quick tap on the left or right third of the page turns it (phones and
    // tablets, like an e-reader). Long presses select text, so they never count.
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && Date.now() - start.t < 300) {
      if (!coarsePointer() || window.getSelection()?.toString()) return;
      if ((e.target as HTMLElement).closest("button, a, input, textarea, [role=dialog]")) return;
      const box = e.currentTarget.getBoundingClientRect();
      const x = (t.clientX - box.left) / box.width;
      if (x < 1 / 3) step(-1);
      else if (x > 2 / 3) step(1);
      return;
    }
    if (Date.now() - start.t > 700 || Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const el = e.currentTarget;
    if (el.scrollWidth > el.clientWidth + 2) return;
    if (window.getSelection()?.toString()) return;
    step(dx < 0 ? 1 : -1);
  }

  // Keep scrolling past the bottom of a page to turn to the next one (and past
  // the top to go back). A short lock stops trackpad momentum flipping several.
  function onWheel(e: ReactWheelEvent<HTMLDivElement>) {
    if (mode === "scroll" || e.ctrlKey || e.deltaY === 0) return;
    const el = e.currentTarget;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
    const atTop = el.scrollTop <= 2;
    const w = wheel.current;
    if ((e.deltaY > 0 && !atBottom) || (e.deltaY < 0 && !atTop)) {
      w.acc = 0;
      return;
    }
    if (Date.now() < w.lockedUntil) return;
    w.acc += e.deltaY;
    if (Math.abs(w.acc) < 120) return;
    const forward = w.acc > 0;
    w.acc = 0;
    w.lockedUntil = Date.now() + 900;
    if (mode === "book" && numPages > 0) step(forward ? 1 : -1);
    else goTo(pageRef.current + (forward ? 1 : -1), { land: forward ? "top" : "bottom" });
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
  /** Remove at once, but only tell the server once the Undo toast has gone. */
  function undoableDelete(key: string, text: string, commit: () => Promise<unknown>, restore: () => void, failMessage: string) {
    let done = false;
    const run = () => {
      if (done) return;
      done = true;
      pendingDeletes.current.delete(key);
      commit().catch((err) => {
        restore();
        setActionError(errorMessage(err, failMessage));
      });
    };
    const timer = setTimeout(run, 7000);
    pendingDeletes.current.set(key, () => {
      clearTimeout(timer);
      run();
    });
    toast(text, {
      duration: 7000,
      action: {
        label: "Undo",
        onClick: () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          pendingDeletes.current.delete(key);
          restore();
        },
      },
    });
  }

  function removeBookmark(id: number) {
    const removed = bookmarks.find((b) => b.id === id);
    if (!removed || id < 0) return; // unknown, or still being created
    setActionError(null);
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
    undoableDelete(
      `bookmark-${id}`,
      `Bookmark on page ${removed.page} removed`,
      () => deleteBookmark(id),
      () => setBookmarks((prev) => (prev.some((b) => b.id === id) ? prev : [...prev, removed].sort(byPage))),
      "Couldn't remove the bookmark."
    );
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
  function removeAnnotation(id: number) {
    const removed = annotations.find((a) => a.id === id);
    if (!removed || id < 0) return;
    setActionError(null);
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
    undoableDelete(
      `note-${id}`,
      `Note on page ${removed.page} deleted`,
      () => deleteAnnotation(id),
      () => setAnnotations((prev) => (prev.some((a) => a.id === id) ? prev : [...prev, removed].sort((a, b) => a.id - b.id))),
      "Couldn't delete the note."
    );
  }

  // ---- Layout ---------------------------------------------------------------
  const base = pageSize ?? FALLBACK_PAGE_SIZE;
  const narrow = viewer.w > 0 && viewer.w < 640;
  // Room either side of the page for the big turn arrows (single mode).
  const gutter = narrow ? 12 : mode !== "scroll" ? 96 : 32;
  const fitScale = useMemo(() => {
    if (!viewer.w || !viewer.h) return 1.2;
    // The book view fits two pages side by side.
    const byWidth = (viewer.w - gutter * 2) / (base.width * (mode === "book" ? 2 : 1));
    const byHeight = (viewer.h - 48) / base.height;
    const s = mode !== "scroll" ? Math.min(byWidth, byHeight) : Math.min(byWidth, 1.6);
    return clamp(Math.round(s * 100) / 100, MIN_ZOOM, MAX_ZOOM);
  }, [viewer, gutter, base.width, base.height, mode]);
  const scale = zoom ?? fitScale;

  function zoomBy(step: number) {
    setZoom(clamp(Math.round((scale + step) * 10) / 10, MIN_ZOOM, MAX_ZOOM));
  }

  const pageProps = {
    scale,
    renderTextLayer: true,
    renderAnnotationLayer: false,
    loading: null,
    // 3x phone screens at high zoom would otherwise render enormous canvases.
    devicePixelRatio: typeof window === "undefined" ? 1 : Math.min(window.devicePixelRatio || 1, 2),
  };
  const pageBox = { width: Math.round(base.width * scale), height: Math.round(base.height * scale) };
  const paperVars = {
    "--page-filter": THEME_PAGE_FILTER[theme],
    "--leaf-bg": THEME_LEAF_BG[theme],
  } as CSSProperties;

  // Single mode keeps the pages either side mounted (hidden) so a turn shows a
  // page that has already drawn, plus the page that is turning away.
  const leaves = useMemo(() => {
    if (!numPages) return [];
    const set = new Set<number>();
    for (let n = pageNumber - 1; n <= pageNumber + 1; n++) if (n >= 1 && n <= numPages) set.add(n);
    if (turn) set.add(turn.from);
    return [...set].sort((a, b) => a - b);
  }, [numPages, pageNumber, turn]);

  function leafClass(n: number): string {
    if (n === pageNumber) {
      if (!turn) return "leaf-current";
      if (turn.dir === "prev") return "leaf-flipping leaf-flip-in";
      if (turn.dir === "jump") return "leaf-flipping leaf-fade-in";
      return "leaf-under leaf-reveal";
    }
    if (turn && n === turn.from) {
      if (turn.dir === "next") return "leaf-flipping leaf-flip-out";
      if (turn.dir === "jump") return "leaf-current leaf-fade-out";
      return "leaf-under leaf-cover";
    }
    return "leaf-idle";
  }

  // Book view: the spreads either side stay mounted (hidden) so a turn reveals
  // pages that have already drawn; each page keeps its element while its role
  // (shown, turning away, landing, hidden) changes.
  const spread = mode === "book" && numPages > 0 ? spreadOf(pageNumber, numPages) : [pageNumber];
  const bookPages = useMemo(() => {
    if (mode !== "book" || !numPages) return [];
    const set = new Set(spreadOf(pageNumber, numPages));
    const next = nextSpreadStart(pageNumber, numPages);
    const prev = prevSpreadStart(pageNumber, numPages);
    if (next) spreadOf(next, numPages).forEach((n) => set.add(n));
    if (prev) spreadOf(prev, numPages).forEach((n) => set.add(n));
    if (turn) spreadOf(turn.from, numPages).forEach((n) => set.add(n));
    return [...set].sort((a, b) => a - b);
  }, [mode, numPages, pageNumber, turn]);

  function bookPageClass(n: number): string {
    const side = pageSlot(n, numPages);
    const shown = spread.includes(n);
    const role = (() => {
      if (!turn) return shown ? "bp-static" : "bp-hidden";
      const leaving = spreadOf(turn.from, numPages).includes(n);
      if (turn.dir === "jump") return shown ? "bp-static bp-fade-in" : leaving ? "bp-turn bp-fade-out" : "bp-hidden";
      // Forward: the right-hand page lifts off the spine and the next left-hand
      // page lands on the other side. Backward is the mirror image.
      if (turn.dir === "next") {
        if (leaving && side === "right") return "bp-turn bp-out-right";
        if (shown && side === "left") return "bp-turn bp-in-left";
      } else {
        if (leaving && side === "left") return "bp-turn bp-out-left";
        if (shown && side === "right") return "bp-turn bp-in-right";
      }
      return shown || leaving ? "bp-static" : "bp-hidden";
    })();
    return `book-page slot-${side} ${role}`;
  }

  const shownPage = scrub ?? pageNumber;
  const lastShown = spread[spread.length - 1];
  const percent = numPages ? Math.round((lastShown / numPages) * 100) : 0;
  const fill = numPages > 1 ? ((shownPage - 1) / (numPages - 1)) * 100 : 0;
  const pagesLeft = Math.max(0, numPages - lastShown);
  const timeLeft = pace !== null && pagesLeft > 0 ? timeLeftLabel(pagesLeft * pace) : "";
  const notesOnPage = annotations.filter((a) => spread.includes(a.page)).length;
  const atStart = pageNumber <= 1;
  const atEnd = mode === "book" && numPages > 0 ? nextSpreadStart(pageNumber, numPages) === null : pageNumber >= numPages;

  return (
    <div ref={containerRef} className="flex h-[calc(100dvh-4rem-1px)] flex-col bg-white dark:bg-zinc-900">
      {/* ---- Toolbar ---- */}
      <div className="relative z-40 flex flex-wrap items-center gap-x-1 gap-y-1.5 border-b border-zinc-200 bg-white/95 px-2 py-1.5 text-sm backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95 sm:px-3">
        <Link
          href={`/books/${bookId}`}
          className="group inline-flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
        >
          <Icon name="back" className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:-translate-x-0.5" />
          <span className="max-w-[11rem] truncate font-medium sm:max-w-[16rem]">{book?.title ?? "Back"}</span>
        </Link>

        {book && (
          <div className="hidden md:block">
            <FormatSwitcher book={book} current="read" live={numPages ? (pageNumber <= 1 ? 0 : Math.round((pageNumber / numPages) * 100)) : null} compact />
          </div>
        )}
        <div className="hidden xl:block">
          <GoalChip tone="light" />
        </div>

        {book?.has_quiz && (
          <Link
            href={`/books/${bookId}/quiz`}
            className="hidden rounded-full border border-indigo-200 px-2.5 py-0.5 text-xs font-medium text-indigo-700 transition-colors hover:bg-indigo-50 dark:border-indigo-900 dark:text-indigo-300 dark:hover:bg-indigo-950/50 md:inline-block"
          >
            Take the quiz
          </Link>
        )}

        <div className="mx-1 hidden h-6 w-px bg-zinc-200 dark:bg-zinc-800 lg:block" />

        <div className="ml-auto flex items-center gap-0.5">
          {/* Display settings: one "Aa" popover instead of a dozen toolbar
              buttons (Hick, progressive disclosure). */}
          <div ref={displayRef} className="relative">
            <button
              onClick={() => setDisplayOpen((o) => !o)}
              aria-expanded={displayOpen}
              aria-haspopup="dialog"
              aria-controls="reader-display"
              className={btn(displayOpen, "font-semibold")}
              title="Display: theme, layout, zoom"
            >
              <span aria-hidden="true" className="font-serif text-base leading-none">Aa</span>
              <span className="sr-only">Display settings</span>
            </button>
            {displayOpen && (
              <div
                id="reader-display"
                role="dialog"
                aria-label="Display settings"
                className="anim-pop absolute right-0 top-full z-40 mt-2 w-[min(20rem,calc(100vw-1rem))] space-y-4 rounded-2xl border border-zinc-200 bg-white p-4 text-sm shadow-2xl dark:border-zinc-700 dark:bg-zinc-900"
              >
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Page colour</p>
                  <div className="flex gap-2" role="group" aria-label="Page theme">
                    {THEMES.map((t) => (
                      <button
                        key={t.id}
                        onClick={() => setTheme(t.id)}
                        aria-pressed={theme === t.id}
                        className={`flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg border px-2 text-xs font-medium transition ${
                          theme === t.id
                            ? "border-indigo-500 ring-2 ring-indigo-500/30 text-zinc-900 dark:text-white"
                            : "border-zinc-200 text-zinc-600 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-300"
                        }`}
                      >
                        <span className="h-4 w-4 rounded-full border border-zinc-300 dark:border-zinc-600" style={{ backgroundColor: t.swatch }} aria-hidden="true" />
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Layout</p>
                  <div className="flex gap-2" role="group" aria-label="View mode">
                    {(
                      [
                        ["single", "Single"],
                        ["book", "Two-page"],
                        ["scroll", "Scroll"],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        onClick={() => changeViewMode(m)}
                        aria-pressed={viewMode === m}
                        title={m === "book" && bookTooNarrow ? "Two-page book: widen the window to see two pages" : undefined}
                        className={`flex min-h-10 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1 text-xs font-medium transition ${
                          viewMode === m
                            ? "border-indigo-500 ring-2 ring-indigo-500/30 text-zinc-900 dark:text-white"
                            : "border-zinc-200 text-zinc-600 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-300"
                        }`}
                      >
                        <Icon name={m} className="h-4 w-4" />
                        {label}
                      </button>
                    ))}
                  </div>
                  {bookTooNarrow && <p className={`mt-1 text-xs ${muted}`}>Widen the window to see two pages.</p>}
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Zoom</p>
                  <div className="flex items-center gap-2">
                    <button onClick={() => zoomBy(-0.1)} disabled={scale <= MIN_ZOOM} className={btn(false, "border border-zinc-200 dark:border-zinc-700")} aria-label="Zoom out" title="Zoom out (−)">
                      <Icon name="minus" className="h-4 w-4" />
                    </button>
                    <span className="w-12 text-center text-sm font-medium tabular-nums text-zinc-700 dark:text-zinc-200" aria-live="polite">
                      {Math.round(scale * 100)}%
                    </span>
                    <button onClick={() => zoomBy(0.1)} disabled={scale >= MAX_ZOOM} className={btn(false, "border border-zinc-200 dark:border-zinc-700")} aria-label="Zoom in" title="Zoom in (+)">
                      <Icon name="plus" className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => setZoom(null)}
                      aria-pressed={zoom === null}
                      className={btn(zoom === null, "ml-auto border border-zinc-200 text-xs dark:border-zinc-700")}
                      title="Fit the page to the window (0)"
                    >
                      Fit page
                    </button>
                  </div>
                </div>

                <div className="space-y-1 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                  <SettingSwitch label="Page-turn animation" hint="T" on={motion} onChange={() => setMotion((m) => !m)} />
                  <SettingSwitch label="Show page number after each turn" hint="P" on={pagePill} onChange={() => setPagePill((v) => !v)} />
                  {book?.has_quiz && (
                    <SettingSwitch label="Quick check after each chapter" hint="Q" on={quickChecks} onChange={() => setQuickChecksEnabled(!quickChecks)} />
                  )}
                </div>

                <button
                  onClick={() => {
                    setDisplayOpen(false);
                    setShowHelp(true);
                  }}
                  className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-left text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800 max-sm:hidden"
                >
                  <Icon name="keyboard" className="h-4 w-4" /> Keyboard shortcuts <Kbd>?</Kbd>
                </button>
              </div>
            )}
          </div>

          {book?.has_audio && (
            <button
              onClick={toggleReadAlong}
              aria-pressed={readAlongOn}
              className={btn(readAlongOn)}
              title="Read along: the audiobook narrates and the pages turn with it"
              aria-label="Read along with the audiobook"
            >
              <Icon name="headphones" />
              <span className="hidden lg:inline">Read along</span>
            </button>
          )}
          <button
            onClick={captureSelection}
            className={`${BTN_BASE} bg-amber-100 font-medium text-amber-900 hover:bg-amber-200 dark:bg-amber-900/40 dark:text-amber-200 dark:hover:bg-amber-900/60`}
            title="Highlight the selected text"
            aria-label="Highlight the selected text"
          >
            <Icon name="highlight" className="h-4 w-4" />
            <span className="hidden sm:inline">Highlight</span>
          </button>

          <span className="mx-1 hidden h-6 w-px bg-zinc-200 dark:bg-zinc-800 sm:block" aria-hidden="true" />

          {/* Navigation and saving: always visible, at the end where the eye lands. */}
          <button
            onClick={() => setPanel(panel === "contents" ? null : "contents")}
            aria-pressed={panel === "contents"}
            aria-label="Contents"
            title="Contents"
            className={btn(panel === "contents")}
          >
            <Icon name="toc" />
            <span className="hidden md:inline">Contents</span>
          </button>
          <button
            onClick={toggleBookmark}
            className={currentBookmark ? `${BTN_BASE} text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40` : BTN}
            title={currentBookmark ? "Remove the bookmark on this page (B)" : "Bookmark this page (B)"}
            aria-label={currentBookmark ? "Remove the bookmark on this page" : "Bookmark this page"}
            aria-pressed={!!currentBookmark}
          >
            <span key={currentBookmark ? "on" : "off"} className="anim-pop inline-flex">
              <Icon name="bookmark" fill={!!currentBookmark} />
            </span>
          </button>
          <button
            onClick={() => setPanel(panel === "bookmarks" ? null : "bookmarks")}
            aria-pressed={panel === "bookmarks"}
            aria-label="Bookmarks"
            title="Bookmarks"
            className={btn(panel === "bookmarks")}
          >
            <Icon name="list" />
            <span className="hidden md:inline">Bookmarks</span>
            {bookmarks.length > 0 && <CountBadge n={bookmarks.length} />}
          </button>
          <button
            onClick={() => setPanel(panel === "notes" ? null : "notes")}
            aria-pressed={panel === "notes"}
            aria-label="Notes"
            title="Highlights & notes"
            className={btn(panel === "notes")}
          >
            <Icon name="note" />
            <span className="hidden md:inline">Notes</span>
            {annotations.length > 0 && <CountBadge n={annotations.length} />}
          </button>
          <button onClick={toggleFullscreen} className={BTN} title="Fullscreen (F)" aria-label="Toggle fullscreen">
            <Icon name={isFullscreen ? "shrink" : "expand"} />
          </button>
        </div>
      </div>

      {actionError && (
        <div role="alert" className="anim-fade-up flex items-center gap-2 border-b border-red-200 bg-red-50 px-3 py-1.5 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
          <span className="flex-1">{actionError}</span>
          <button onClick={() => setActionError(null)} className="rounded px-1 hover:bg-red-100 dark:hover:bg-red-900/60" aria-label="Dismiss error">
            ✕
          </button>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        {/* ---- Viewer ---- */}
        <div className={`relative min-w-0 flex-1 overflow-hidden transition-colors duration-500 ${THEME_BG[theme]}`}>
          <div
            ref={scrollRef}
            onWheel={onWheel}
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
            className="absolute inset-0 overflow-auto overscroll-contain"
          >
            <Document
              file={file}
              onLoadSuccess={onDocumentLoad}
              onLoadError={(e) => {
                // A broken offline copy (evicted, corrupt): read the streamed one instead.
                if (local) fallbackToNetwork();
                else setLoadError(e.message);
              }}
              loading={<PageLoader label="Opening your book…" className="h-full py-20" />}
              error={
                <div className="anim-fade-up py-20 text-center text-red-600">
                  {loadError ?? srcError ?? "Could not load this PDF."}
                  <div className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
                    Make sure you own this book and a PDF has been uploaded.
                  </div>
                </div>
              }
            >
              {numPages > 0 &&
                (mode === "book" ? (
                  <div className="flex min-h-full w-max min-w-full items-center justify-center py-6" style={{ paddingInline: gutter }}>
                    <div
                      ref={stageRef}
                      className="book-stage anim-pop"
                      style={{ width: pageBox.width * 2, height: pageBox.height, ...paperVars }}
                      data-testid="reader-book"
                    >
                      {spread.length === 2 && <div className="book-spine" aria-hidden="true" />}
                      {bookPages.map((n) => (
                        <div
                          key={n}
                          className={bookPageClass(n)}
                          aria-hidden={!spread.includes(n)}
                          data-testid={spread.includes(n) ? "reader-current-page" : undefined}
                          data-page={spread.includes(n) ? n : undefined}
                        >
                          <Page pageNumber={n} {...pageProps} onLoadSuccess={onPageLoad} />
                          {bookmarks.some((b) => b.page === n) && (
                            <div className="reader-ribbon" aria-hidden="true">
                              <svg viewBox="0 0 24 40" className="h-full w-full drop-shadow">
                                <path d="M0 0h24v40l-12-9-12 9z" fill="#e11d48" />
                              </svg>
                            </div>
                          )}
                        </div>
                      ))}
                      {notesOnPage > 0 && !turn && (
                        <button
                          key={`notes-${pageNumber}`}
                          onClick={() => setPanel("notes")}
                          className="anim-pop absolute -right-3 top-12 z-10 flex h-7 min-w-7 items-center justify-center rounded-full bg-amber-300 px-1.5 text-xs font-semibold text-amber-950 shadow-md transition-transform hover:scale-110"
                          title={`${notesOnPage} note${notesOnPage === 1 ? "" : "s"} on these pages`}
                          aria-label={`Open the ${notesOnPage} note${notesOnPage === 1 ? "" : "s"} on these pages`}
                        >
                          {notesOnPage}
                        </button>
                      )}
                    </div>
                  </div>
                ) : mode === "single" ? (
                  <div className="flex min-h-full w-max min-w-full items-center justify-center py-6" style={{ paddingInline: gutter }}>
                    <div ref={stageRef} className="reader-stage anim-pop" style={{ ...pageBox, ...paperVars }}>
                      {leaves.map((n) => (
                        <div
                          key={n}
                          className={`reader-leaf ${leafClass(n)}`}
                          aria-hidden={n !== pageNumber}
                          data-testid={n === pageNumber ? "reader-current-page" : undefined}
                        >
                          <Page pageNumber={n} {...pageProps} onLoadSuccess={onPageLoad} />
                        </div>
                      ))}
                      {currentBookmark && (
                        <div key={`ribbon-${pageNumber}`} className="reader-ribbon" aria-hidden="true">
                          <svg viewBox="0 0 24 40" className="h-full w-full drop-shadow">
                            <path d="M0 0h24v40l-12-9-12 9z" fill="#e11d48" />
                          </svg>
                        </div>
                      )}
                      {notesOnPage > 0 && !turn && (
                        <button
                          key={`notes-${pageNumber}`}
                          onClick={() => setPanel("notes")}
                          className="anim-pop absolute -right-3 top-12 z-10 flex h-7 min-w-7 items-center justify-center rounded-full bg-amber-300 px-1.5 text-xs font-semibold text-amber-950 shadow-md transition-transform hover:scale-110"
                          title={`${notesOnPage} note${notesOnPage === 1 ? "" : "s"} on this page`}
                          aria-label={`Open the ${notesOnPage} note${notesOnPage === 1 ? "" : "s"} on this page`}
                        >
                          {notesOnPage}
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex w-max min-w-full flex-col items-center gap-6 py-6" style={{ paddingInline: gutter, ...paperVars }}>
                    {Array.from({ length: numPages }, (_, i) => {
                      const n = i + 1;
                      const rendered = Math.abs(n - pageNumber) <= RENDER_WINDOW;
                      return (
                        <div key={n} id={`pdf-page-${n}`} data-page={n} className="relative">
                          <div className={`reader-sheet ${rendered ? "reader-fade-in" : ""}`} style={rendered ? undefined : pageBox} aria-hidden={!rendered || undefined}>
                            {rendered && <Page pageNumber={n} {...pageProps} onLoadSuccess={onPageLoad} />}
                          </div>
                          {bookmarks.some((b) => b.page === n) && (
                            <div className="reader-ribbon" aria-hidden="true">
                              <svg viewBox="0 0 24 40" className="h-full w-full drop-shadow">
                                <path d="M0 0h24v40l-12-9-12 9z" fill="#e11d48" />
                              </svg>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
            </Document>
          </div>

          {/* Big, always-visible page-turn arrows */}
          {mode !== "scroll" && numPages > 0 && (
            <>
              <TurnArrow side="prev" disabled={atStart} pulse={false} onClick={() => step(-1)} />
              <TurnArrow side="next" disabled={atEnd} pulse={showHint} onClick={() => step(1)} />
            </>
          )}

          {/* "Page n of m" flash after each turn */}
          {pagePill && flash > 0 && numPages > 0 && (
            <div key={flash} className="reader-toast pointer-events-none absolute bottom-5 left-1/2 z-20 rounded-full bg-zinc-900/85 px-4 py-1.5 text-sm font-medium text-white shadow-lg backdrop-blur dark:bg-white/90 dark:text-zinc-900">
              {spread.length === 2 ? `Pages ${spread[0]}–${spread[1]}` : `Page ${pageNumber}`} <span className="opacity-60">of {numPages}</span>
              {currentChapter && <span className="ml-1 hidden max-w-[16rem] truncate align-bottom opacity-60 sm:inline-block">· {currentChapter.title}</span>}
            </div>
          )}

          {/* First-visit tip */}
          {showHint && numPages > 0 && (
            <div className="anim-fade-up absolute inset-x-0 top-4 z-30 flex justify-center px-4">
              <div className="flex max-w-md items-center gap-3 rounded-2xl bg-zinc-900/90 px-4 py-3 text-sm text-white shadow-2xl backdrop-blur dark:bg-white/95 dark:text-zinc-900">
                <span className="text-xl" aria-hidden="true">📖</span>
                <p className="leading-snug">
                  Turn pages with the <b>arrows</b>, a <b>tap</b> on the page edge, a <b>swipe</b>, scrolling past the page, or <Kbd>←</Kbd> <Kbd>→</Kbd>.
                </p>
                <button onClick={dismissHint} className="shrink-0 rounded-full p-1 opacity-70 transition hover:bg-white/10 hover:opacity-100 dark:hover:bg-zinc-900/10" aria-label="Dismiss tip">
                  <Icon name="close" className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Keyboard shortcuts */}
          {showHelp && (
            <div className="anim-pop absolute right-3 top-3 z-30 w-72 rounded-2xl border border-zinc-200 bg-white p-4 text-sm shadow-2xl dark:border-zinc-700 dark:bg-zinc-900">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-semibold text-zinc-900 dark:text-zinc-100">Keyboard shortcuts</h3>
                <button onClick={() => setShowHelp(false)} className="rounded-full p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label="Close shortcuts">
                  <Icon name="close" className="h-4 w-4" />
                </button>
              </div>
              <dl className="space-y-2 text-zinc-600 dark:text-zinc-300">
                {(
                  [
                    [["←", "→"], "Previous / next page"],
                    [["Home", "End"], "First / last page"],
                    [["B"], "Bookmark this page"],
                    [["D"], "Two-page book / single page"],
                    [["T"], "Page-turn animation on / off"],
                    [["P"], "Page number pill on / off"],
                    [["Q"], "Chapter quick checks on / off"],
                    [["+", "−"], "Zoom in / out"],
                    [["0"], "Fit page to window"],
                    [["F"], "Fullscreen"],
                    [["Esc"], "Close panel"],
                  ] as const
                ).map(([keys, label]) => (
                  <div key={label} className="flex items-center justify-between gap-3">
                    <dt className="flex gap-1">
                      {keys.map((k) => (
                        <Kbd key={k}>{k}</Kbd>
                      ))}
                    </dt>
                    <dd>{label}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {/* Finished the book */}
          {celebrate && book && (
            <FinishCard
              book={book}
              finished="read"
              onReplay={() => {
                setCelebrate(false);
                goTo(1);
              }}
              onClose={() => setCelebrate(false)}
            />
          )}

          {/* Resumed: say where, and offer the start (same as audio and video) */}
          {resumedAt !== null && !celebrate && numPages > 0 && (
            <div className="anim-fade-up absolute left-3 top-3 z-20 flex items-center gap-2 rounded-full bg-zinc-900/85 py-1 pl-3.5 pr-1 text-sm text-white shadow-lg ring-1 ring-white/10 backdrop-blur dark:bg-white/90 dark:text-zinc-900">
              <span>
                Back on page <b className="tabular-nums">{resumedAt}</b>
              </span>
              <button
                onClick={() => {
                  setResumedAt(null);
                  goTo(1);
                }}
                className="min-h-8 rounded-full bg-white/15 px-3 text-xs font-medium transition hover:bg-white/25 dark:bg-zinc-900/10 dark:hover:bg-zinc-900/20"
              >
                Start over
              </button>
            </div>
          )}

          {/* Read-along controls */}
          {readAlongOn && (
            <div className="anim-fade-up absolute inset-x-0 top-3 z-20 flex justify-center px-3">
              <div className="flex max-w-full items-center gap-1.5 rounded-full bg-zinc-900/90 py-1 pl-1 pr-1.5 text-sm text-white shadow-xl backdrop-blur dark:bg-white/95 dark:text-zinc-900">
                <button
                  onClick={audio.togglePlay}
                  disabled={!audio.ready}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-zinc-900 transition hover:scale-105 active:scale-95 disabled:opacity-50 dark:bg-zinc-900 dark:text-white"
                  aria-label={audio.playing ? "Pause the narration" : "Play the narration"}
                >
                  <svg key={audio.playing ? "pause" : "play"} viewBox="0 0 24 24" className="anim-pop h-4 w-4" fill="currentColor" aria-hidden="true">
                    {audio.playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5.5v13a1 1 0 001.5.86l10.5-6.5a1 1 0 000-1.72L9.5 4.64A1 1 0 008 5.5z" />}
                  </svg>
                </button>
                <button onClick={() => audio.skip(-15)} className="rounded-full px-2 py-1 text-xs font-bold opacity-80 transition hover:opacity-100" aria-label="Back 15 seconds">
                  −15
                </button>
                <span className="truncate px-1 text-xs tabular-nums">
                  {audio.error ? (
                    <span className="text-rose-300 dark:text-rose-600">{audio.error}</span>
                  ) : audio.ready && audioDuration > 0 ? (
                    <>
                      <span aria-hidden="true">🎧 </span>Reading along · {clock(audio.current)} / {clock(audioDuration)}
                    </>
                  ) : (
                    "Getting the narration ready…"
                  )}
                </span>
                <button onClick={toggleReadAlong} className="rounded-full p-1.5 opacity-70 transition hover:opacity-100" aria-label="Stop reading along">
                  <Icon name="close" className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* End-of-chapter practice */}
          {checkpointChapter !== null && !celebrate && (
            <div className="absolute inset-x-0 bottom-16 z-30 flex justify-center px-4">
              <div className="w-full max-w-md">
                <CheckpointCard
                  bookId={bookId}
                  chapterId={checkpointChapter}
                  chapterTitle={bookChapters.find((c) => c.id === checkpointChapter)?.title}
                  format="read"
                  onClose={() => setCheckpointChapter(null)}
                  tone="light"
                />
              </div>
            </div>
          )}
        </div>

        {/* ---- Side panel ---- */}
        {panel && (
          <aside className="reader-panel-in absolute inset-y-0 right-0 z-30 w-80 max-w-[88vw] shrink-0 overflow-auto border-l border-zinc-200 bg-white p-4 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 sm:static sm:shadow-none">
            <button
              onClick={() => setPanel(null)}
              className="absolute right-3 top-3 rounded-full p-1.5 text-zinc-500 transition hover:rotate-90 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              aria-label="Close panel"
            >
              <Icon name="close" className="h-4 w-4" />
            </button>
            {panel === "contents" && (
              <div>
                <h3 className="mb-3 pr-8 font-semibold text-zinc-900 dark:text-zinc-100">Contents</h3>
                <ChapterList
                  chapters={contents}
                  activeIndex={chapterIdx}
                  label={(c) => `p. ${c.start}`}
                  onPick={(c) => {
                    goTo(c.start);
                    if (narrow) setPanel(null);
                  }}
                  quickChecks={!!book?.has_quiz}
                  tone="light"
                />
              </div>
            )}
            {panel === "bookmarks" && (
              <BookmarksPanel bookmarks={bookmarks} current={pageNumber} onJump={goTo} onRemove={removeBookmark} />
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

      {/* ---- Progress bar / page navigator ---- */}
      <footer className="relative z-20 flex items-center gap-2 border-t border-zinc-200 bg-white/95 px-2 py-2 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95 sm:gap-3 sm:px-4">
        <button onClick={() => step(-1)} disabled={atStart} className={btn()} aria-label="Previous page" title="Previous page (←)">
          <Icon name="prev" />
        </button>
        <span className="flex shrink-0 items-center gap-1 text-sm tabular-nums text-zinc-600 dark:text-zinc-300">
          <input
            type="number"
            value={pageDraft ?? String(spread[0] ?? pageNumber)}
            min={1}
            max={numPages || 1}
            aria-label="Page number"
            onChange={(e) => setPageDraft(e.target.value)}
            onBlur={commitPageDraft}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitPageDraft();
              else if (e.key === "Escape") setPageDraft(null);
            }}
            className="w-14 rounded-lg border border-zinc-300 bg-white px-1.5 py-1 text-center font-medium text-zinc-900 transition focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
          />
          {spread.length === 2 && <span aria-label={`and page ${spread[1]}`}>–{spread[1]}</span>}
          <span>/ {numPages || "…"}</span>
        </span>

        <div className="relative mx-1 flex-1 py-2">
          {/* Bookmark and note markers along the track */}
          {numPages > 1 && (
            <div className="pointer-events-none absolute inset-x-2 top-1/2 h-0" aria-hidden="true">
              {contents.map((c) => (
                <span
                  key={`c${c.id}`}
                  className="absolute -top-1 h-2 w-0.5 -translate-x-1/2 rounded-full bg-zinc-400/70 dark:bg-zinc-500"
                  style={{ left: `${((c.start - 1) / (numPages - 1)) * 100}%` }}
                />
              ))}
              {annotations.map((a) => (
                <span
                  key={`n${a.id}`}
                  className="absolute -top-3.5 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-amber-400"
                  style={{ left: `${((a.page - 1) / (numPages - 1)) * 100}%` }}
                />
              ))}
              {bookmarks.map((b) => (
                <span
                  key={`b${b.id}`}
                  className="anim-pop absolute -top-4 h-2.5 w-1.5 -translate-x-1/2 rounded-b-sm bg-rose-500"
                  style={{ left: `${((b.page - 1) / (numPages - 1)) * 100}%` }}
                />
              ))}
            </div>
          )}
          <input
            type="range"
            min={1}
            max={numPages || 1}
            value={shownPage}
            disabled={numPages < 2}
            aria-label="Reading progress: drag to jump to a page"
            aria-valuetext={`Page ${shownPage} of ${numPages}`}
            onChange={(e) => setScrub(Number(e.target.value))}
            onPointerUp={commitScrub}
            onKeyUp={commitScrub}
            onBlur={commitScrub}
            className="reader-range w-full"
            style={{ "--fill": `${fill}%` } as CSSProperties}
          />
          {scrub !== null && (
            <div
              className="anim-pop pointer-events-none absolute -top-8 -translate-x-1/2 rounded-md bg-zinc-900 px-2 py-0.5 text-xs font-semibold text-white shadow-lg dark:bg-white dark:text-zinc-900"
              style={{ left: `calc(${fill}% + ${8 - fill * 0.16}px)` }}
            >
              Page {scrub}
            </div>
          )}
        </div>

        {currentChapter && (
          <button
            onClick={() => setPanel("contents")}
            className="hidden max-w-[12rem] shrink truncate rounded-md px-1.5 py-0.5 text-left text-xs text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white lg:block"
            title={`Chapter ${chapterIdx + 1} of ${contents.length}: ${currentChapter.title}`}
          >
            <span className="block text-[10px] uppercase tracking-wider opacity-70">
              Chapter {chapterIdx + 1} of {contents.length}
            </span>
            <span className="block truncate font-medium">{currentChapter.title}</span>
          </button>
        )}
        {syncFails >= 2 && (
          <span role="status" className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200" title="We couldn't save your page to your account. We'll keep trying.">
            Not synced, retrying…
          </span>
        )}
        <span className="hidden shrink-0 text-right text-xs leading-tight text-zinc-500 tabular-nums dark:text-zinc-400 sm:block">
          <span className="block font-semibold text-zinc-800 dark:text-zinc-100">{percent}% read</span>
          {numPages > 0 &&
            (pagesLeft === 0
              ? "Last page"
              : timeLeft
                ? <span title={`${pagesLeft} pages left, at your reading pace`}>About {timeLeft}</span>
                : `${pagesLeft} page${pagesLeft === 1 ? "" : "s"} left`)}
        </span>

        <button onClick={() => step(1)} disabled={atEnd} className={btn()} aria-label="Next page" title="Next page (→)">
          <Icon name="next" />
        </button>
      </footer>
    </div>
  );
}

function TurnArrow({
  side,
  disabled,
  pulse,
  onClick,
}: {
  side: "prev" | "next";
  disabled: boolean;
  pulse: boolean;
  onClick: () => void;
}) {
  const isNext = side === "next";
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={isNext ? "Turn to the next page" : "Turn to the previous page"}
      title={isNext ? "Next page (→)" : "Previous page (←)"}
      // Full-height click zone in the margin on wider screens; just the round
      // button on phones, so the page edge stays selectable.
      className={`group pointer-events-none absolute inset-y-0 z-10 flex focus-visible:outline-none w-14 items-center justify-center transition-opacity duration-300 disabled:opacity-0 sm:pointer-events-auto sm:w-24 ${
        isNext ? "right-3.5 sm:hover:bg-gradient-to-l" : "left-0 sm:hover:bg-gradient-to-r"
      } from-black/[0.06] to-transparent`}
    >
      <span className="pointer-events-auto relative flex h-10 w-10 items-center justify-center rounded-full group-focus-visible:ring-2 group-focus-visible:ring-indigo-500 group-focus-visible:ring-offset-2 bg-white/85 text-zinc-700 shadow-lg ring-1 ring-black/5 backdrop-blur transition-all duration-200 group-hover:scale-110 group-hover:bg-white group-hover:text-indigo-600 group-hover:shadow-xl group-active:scale-95 dark:bg-zinc-800/85 dark:text-zinc-200 dark:ring-white/10 dark:group-hover:bg-zinc-700 dark:group-hover:text-indigo-300 sm:h-14 sm:w-14">
        {pulse && <span className="anim-ping absolute inset-0 rounded-full bg-indigo-400/50" aria-hidden="true" />}
        <Icon
          name={side}
          className={`relative h-6 w-6 transition-transform duration-200 sm:h-7 sm:w-7 ${isNext ? "group-hover:translate-x-0.5" : "group-hover:-translate-x-0.5"}`}
        />
      </span>
    </button>
  );
}

function SettingSwitch({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: () => void }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={onChange}
      className="flex min-h-10 w-full items-center justify-between gap-3 rounded-lg px-2 text-left text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
    >
      <span>
        {label}
        {hint && <span className="ml-1.5 text-xs text-zinc-400 max-sm:hidden">({hint})</span>}
      </span>
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-indigo-600" : "bg-zinc-300 dark:bg-zinc-600"}`} aria-hidden="true">
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? "left-[1.125rem]" : "left-0.5"}`} />
      </span>
    </button>
  );
}

function CountBadge({ n }: { n: number }) {
  return (
    <span key={n} className="anim-pop min-w-[1.25rem] rounded-full bg-indigo-600 px-1.5 text-center text-[10px] font-semibold leading-[1.25rem] text-white">
      {n}
    </span>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex min-w-[1.6rem] justify-center rounded-md border border-current/20 bg-black/5 px-1.5 py-0.5 font-sans text-xs font-semibold dark:bg-white/10">
      {children}
    </kbd>
  );
}

function BookmarksPanel({
  bookmarks,
  current,
  onJump,
  onRemove,
}: {
  bookmarks: Bookmark[];
  current: number;
  onJump: (p: number) => void;
  onRemove: (id: number) => void;
}) {
  return (
    <div>
      <h3 className="mb-3 pr-8 font-semibold text-zinc-900 dark:text-zinc-100">Bookmarks</h3>
      {bookmarks.length === 0 ? (
        <div className="anim-fade-up rounded-xl border border-dashed border-zinc-300 p-5 text-center dark:border-zinc-700">
          <div className="anim-float mx-auto mb-2 w-fit text-rose-500">
            <Icon name="bookmark" className="h-8 w-8" />
          </div>
          <p className={`text-sm ${muted}`}>No bookmarks yet. Tap the bookmark button or press B to save your place.</p>
        </div>
      ) : (
        <ul className="space-y-1">
          {bookmarks.map((b, i) => (
            <li
              key={b.id}
              className={`anim-fade-up group flex items-center justify-between rounded-lg px-2 py-1.5 transition-colors ${
                b.page === current ? "bg-rose-50 dark:bg-rose-950/40" : "hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
              }`}
              style={{ animationDelay: `${Math.min(i, 10) * 35}ms` }}
            >
              <button onClick={() => onJump(b.page)} className="flex items-center gap-2 text-sm text-zinc-700 hover:underline dark:text-zinc-300">
                <Icon name="bookmark" fill className="h-3.5 w-3.5 text-rose-500" />
                Page {b.page}
                {b.page === current && <span className="text-xs text-rose-600 dark:text-rose-400">· you are here</span>}
              </button>
              <button
                onClick={() => onRemove(b.id)}
                className="-my-1 flex h-10 w-10 items-center justify-center rounded text-xs text-zinc-500 opacity-70 transition hover:text-red-600 focus-visible:opacity-100 group-hover:opacity-100"
                aria-label={`Remove bookmark on page ${b.page}`}
              >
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
  draft: Draft | null;
  setDraft: (d: Draft | null) => void;
  onSaveDraft: () => void;
  onJump: (p: number) => void;
  onRemove: (id: number) => void;
}) {
  return (
    <div>
      <h3 className="mb-3 pr-8 font-semibold text-zinc-900 dark:text-zinc-100">Highlights & notes</h3>

      {draft && (
        <div className="anim-pop mb-4 rounded-xl border border-zinc-200 p-3 shadow-sm dark:border-zinc-800">
          {draft.quoted_text ? (
            <p
              className="mb-2 line-clamp-3 rounded-r border-l-4 py-1 pl-2 text-sm italic text-zinc-700 transition-colors dark:text-zinc-300"
              style={{ borderColor: COLOR_HEX[draft.color], backgroundColor: `${COLOR_HEX[draft.color]}55` }}
            >
              “{draft.quoted_text}”
            </p>
          ) : (
            <p className={`mb-2 text-xs ${muted}`}>Tip: select text in the page first to quote it.</p>
          )}
          <textarea
            value={draft.note}
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            placeholder="Add a note…"
            aria-label="Note"
            rows={2}
            autoFocus
            className="w-full rounded-lg border border-zinc-300 bg-white p-2 text-sm transition focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-800"
          />
          <div className="mt-2 flex items-center gap-1.5">
            {COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setDraft({ ...draft, color: c })}
                className={`h-6 w-6 rounded-full transition-transform duration-200 hover:scale-110 ${draft.color === c ? "scale-110 ring-2 ring-zinc-900 ring-offset-1 dark:ring-zinc-100 dark:ring-offset-zinc-900" : ""}`}
                style={{ backgroundColor: COLOR_HEX[c] }}
                aria-label={`${c} highlight`}
                aria-pressed={draft.color === c}
              />
            ))}
            <button onClick={onSaveDraft} className="ml-auto rounded-lg bg-zinc-900 px-3 py-1 text-xs font-medium text-white transition hover:bg-zinc-700 active:scale-95 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white">
              Save
            </button>
            <button onClick={() => setDraft(null)} className="rounded-lg px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800">
              Cancel
            </button>
          </div>
        </div>
      )}

      {annotations.length === 0 ? (
        !draft && (
          <div className="anim-fade-up rounded-xl border border-dashed border-zinc-300 p-5 text-center dark:border-zinc-700">
            <div className="anim-float mx-auto mb-2 w-fit text-amber-500">
              <Icon name="highlight" className="h-8 w-8" />
            </div>
            <p className={`text-sm ${muted}`}>No notes yet. Select text on the page, then tap Highlight.</p>
          </div>
        )
      ) : (
        <ul className="space-y-2">
          {annotations.map((a, i) => (
            <li
              key={a.id}
              className="anim-fade-up group rounded-lg p-2.5 shadow-sm transition-transform hover:-translate-y-0.5"
              style={{ backgroundColor: COLOR_HEX[a.color], animationDelay: `${Math.min(i, 10) * 35}ms` }}
            >
              <div className="flex items-start justify-between gap-2">
                <button onClick={() => onJump(a.page)} className="text-xs font-semibold text-zinc-700 hover:underline">
                  Page {a.page} →
                </button>
                <button onClick={() => onRemove(a.id)} className="-m-2 flex h-10 w-10 shrink-0 items-center justify-center text-xs text-zinc-700 opacity-70 transition hover:text-red-700 focus-visible:opacity-100 group-hover:opacity-100" aria-label={`Delete note on page ${a.page}`}>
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
