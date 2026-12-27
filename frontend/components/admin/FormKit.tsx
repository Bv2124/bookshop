"use client";

import { useEffect, useId, useState } from "react";
import { btnSecondary, label as labelCls, muted } from "@/components/ui";
import type { UploadProgress } from "@/lib/upload";
import { IconDown } from "./icons";

// Building blocks for the long admin / publisher forms: sections, a collapsed
// "Advanced" disclosure, file fields with inline errors and per-file upload progress,
// a sticky save bar and "jump to the first error".

/** Inline error under a field. `data-field-error` lets scrollToFirstError find it. */
export function FieldError({ id, messages }: { id?: string; messages?: string[] | string | null }) {
  if (!messages || (Array.isArray(messages) && messages.length === 0)) return null;
  const text = Array.isArray(messages) ? messages.join(" ") : messages;
  return (
    <p id={id} data-field-error="" className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">
      {text}
    </p>
  );
}

/** A form section: a fieldset with a visible legend (common region, Miller). */
export function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="rounded-lg border border-zinc-200 p-4 transition-colors duration-300 focus-within:border-zinc-400 dark:border-zinc-800 dark:focus-within:border-zinc-600">
      <legend className="px-1 text-sm font-semibold text-zinc-800 dark:text-zinc-200">{title}</legend>
      {description && <p className={`mb-3 text-xs ${muted}`}>{description}</p>}
      {children}
    </fieldset>
  );
}

/**
 * Progressive disclosure for rarely-needed fields. Collapsed by default, but opened
 * (and kept open) whenever it holds data or an error, so nothing is ever hidden that
 * the user needs to see.
 */
export function Disclosure({
  title,
  summary,
  forceOpen = false,
  children,
}: {
  title: string;
  /** One line of what's inside, shown while collapsed (recognition over recall). */
  summary?: string;
  forceOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(forceOpen);
  const [lastForce, setLastForce] = useState(forceOpen);
  // An error or data appearing later (e.g. after a failed save) opens the panel.
  if (forceOpen !== lastForce) {
    setLastForce(forceOpen);
    if (forceOpen) setOpen(true);
  }
  const panelId = useId();
  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-4 py-2 text-left"
      >
        <span>
          <span className="block text-sm font-semibold text-zinc-800 dark:text-zinc-200">{title}</span>
          {!open && summary && <span className={`block text-xs ${muted}`}>{summary}</span>}
        </span>
        <IconDown className={`h-4 w-4 text-zinc-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <div id={panelId} hidden={!open} className="border-t border-zinc-200 p-4 dark:border-zinc-800">
        {children}
      </div>
    </div>
  );
}

/** Upload bar for one file, with percentage. */
export function ProgressBar({ pct, label }: { pct: number; label: string }) {
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <div className="mt-2 flex items-center gap-2">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={v}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
      >
        <div className="h-full rounded-full bg-violet-600 transition-[width] duration-200" style={{ width: `${v}%` }} />
      </div>
      <span className="w-10 text-right text-xs tabular-nums text-zinc-600 dark:text-zinc-400">{v}%</span>
    </div>
  );
}

/** A labelled file input that shows whether the item already has that file, previews
 *  images, has an inline error slot and an optional per-file upload bar. */
export function FileField({
  id,
  text,
  accept,
  inputRef,
  alreadyHas,
  hint,
  error,
  progress,
  onFile,
  note,
}: {
  id: string;
  text: string;
  accept: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  alreadyHas?: boolean;
  /** A line under the input, e.g. what happens when it is left empty. */
  hint?: string;
  error?: string[];
  /** 0-100 while this file uploads; undefined otherwise. */
  progress?: number;
  onFile?: (file: File | null) => void;
  /** Extra line shown after a file is chosen (e.g. "Length 5:12:00 read from the file"). */
  note?: string | null;
}) {
  const [name, setName] = useState<string | null>(null);
  // A local preview of a chosen image, so the uploader sees the cover before saving.
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const hintId = `${id}-hint`;
  const errId = `${id}-error`;
  const describedBy = [hint && !name ? hintId : null, error?.length ? errId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div data-field="">
      <label className={labelCls} htmlFor={id}>
        {text}{" "}
        {alreadyHas && (
          <span className="font-normal text-emerald-700 dark:text-emerald-400">· uploaded ✓ (choose a file to replace)</span>
        )}
      </label>
      <input
        id={id}
        ref={inputRef}
        type="file"
        accept={accept}
        aria-describedby={describedBy}
        aria-invalid={error?.length ? true : undefined}
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          setName(file?.name ?? null);
          setPreview(file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null);
          onFile?.(file);
        }}
        className="block w-full text-sm text-zinc-600 file:mr-3 file:min-h-10 file:rounded-md file:border-0 file:bg-zinc-900 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-zinc-700 dark:text-zinc-400 dark:file:bg-zinc-100 dark:file:text-zinc-900"
      />
      {hint && !name && <p id={hintId} className={`mt-1 text-xs ${muted}`}>{hint}</p>}
      {name && (
        <p className={`mt-1 text-xs ${muted}`}>
          Selected: {name}
          {note ? ` · ${note}` : ""}
        </p>
      )}
      {progress !== undefined && name && <ProgressBar pct={progress} label={`Uploading ${name}`} />}
      {preview && (
        // eslint-disable-next-line @next/next/no-img-element -- a local blob: URL
        <img src={preview} alt="Preview of the chosen image" className="mt-2 aspect-[3/4] w-24 rounded-md object-cover shadow-sm" />
      )}
      <FieldError id={errId} messages={error} />
    </div>
  );
}

/** Shown under the cover upload: what happens when no photo is chosen. */
export const COVER_FALLBACK_HINT =
  "Upload the book's cover photo. Skip it and we'll use the published cover for well-known titles, or design one from the title and author.";

/** Per-file progress from the whole request's progress. Multipart sends parts in the
 *  order they were appended, so each file owns a slice of the byte stream. */
export function fileProgress(
  files: { key: string; size: number }[],
  p: UploadProgress | null
): Record<string, number> {
  if (!p || !p.total) return {};
  const sum = files.reduce((n, f) => n + f.size, 0);
  let offset = Math.max(0, p.total - sum); // text fields + boundaries come first (roughly)
  const out: Record<string, number> = {};
  for (const f of files) {
    const done = Math.min(Math.max(p.loaded - offset, 0), f.size);
    out[f.key] = f.size ? (done / f.size) * 100 : 100;
    offset += f.size;
  }
  return out;
}

/** Bring the first field error into view and focus its input (or the summary alert). */
export function scrollToFirstError(root: HTMLElement | null): void {
  if (!root) return;
  // Wait a frame so the error messages from the latest render are in the DOM.
  requestAnimationFrame(() => {
    const err = root.querySelector<HTMLElement>("[data-field-error], [data-form-alert]");
    if (!err) return;
    const field = err.closest<HTMLElement>("[data-field]");
    const target =
      field?.querySelector<HTMLElement>("input:not([type=hidden]), textarea, select, button") ??
      (err.hasAttribute("data-form-alert") ? err : null);
    err.scrollIntoView({ block: "center", behavior: "smooth" });
    target?.focus({ preventScroll: true });
  });
}

/**
 * Save bar that sticks to the bottom of the viewport while the form is on screen,
 * so Save is always one click away on long forms (Fitts). Shows dirty/upload state.
 */
export function StickySaveBar({
  children,
  dirty,
  uploading,
  progress,
  onCancel,
}: {
  children: React.ReactNode;
  dirty: boolean;
  uploading: boolean;
  /** Overall upload percentage (0-100) when a file is being sent. */
  progress?: number;
  onCancel?: () => void;
}) {
  return (
    // pr-28 on phones keeps the buttons clear of the floating Micky launcher.
    <div className="sticky bottom-0 z-20 -mx-6 -mb-6 mt-6 flex flex-wrap items-center gap-3 rounded-b-lg border-t border-zinc-200 bg-white/95 px-6 py-3 pr-28 backdrop-blur supports-[backdrop-filter]:bg-white/80 dark:border-zinc-800 dark:bg-zinc-900/95 sm:pr-6">
      {children}
      <div className="flex min-w-0 flex-1 items-center gap-3" aria-live="polite">
        {uploading && progress !== undefined ? (
          <>
            <div className="min-w-24 flex-1">
              <ProgressBar pct={progress} label="Upload progress" />
            </div>
            {onCancel && (
              <button type="button" className={btnSecondary} onClick={onCancel}>
                Cancel upload
              </button>
            )}
          </>
        ) : (
          <span className={`text-xs ${dirty ? "font-medium text-amber-700 dark:text-amber-400" : muted}`}>
            {dirty ? "Unsaved changes" : "No unsaved changes"}
          </span>
        )}
      </div>
    </div>
  );
}

/** "* required" legend shown once at the top of a form. */
export function RequiredNote() {
  return (
    <p className={`text-xs ${muted}`}>
      Fields marked <span aria-hidden="true">*</span>
      <span className="sr-only">with an asterisk</span> are required.
    </p>
  );
}
