"use client";

import { formatDurationInput, normalisePrice, parseDuration } from "@/lib/upload";
import { isYouTube } from "@/lib/youtube";
import { input, label, muted } from "@/components/ui";
import { FieldError } from "./FormKit";

// Fields shared by the admin BookForm and the PublisherBookForm.

/** Price that forgives "₹1,299", "199/-" and spaces, and warns when it is ₹0. */
export function PriceField({
  id,
  value,
  onChange,
  error,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  error?: string[];
}) {
  const clean = normalisePrice(value);
  const free = clean !== "" && Number(clean) === 0;
  const warnId = `${id}-free`;
  const errId = `${id}-error`;
  return (
    <div data-field="">
      <label className={label} htmlFor={id}>Price (₹ INR) *</label>
      <input
        id={id}
        className={input}
        value={value}
        required
        inputMode="decimal"
        placeholder="199"
        aria-invalid={error ? true : undefined}
        aria-describedby={[free ? warnId : null, error ? errId : null].filter(Boolean).join(" ") || undefined}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => onChange(clean)}
      />
      {free && !error && (
        <p id={warnId} className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">
          ₹0 makes this book free for everyone.
        </p>
      )}
      <FieldError id={errId} messages={error} />
    </div>
  );
}

/** Length typed as seconds, m:ss, h:mm:ss or "5h 12m"; tidied to h:mm:ss on blur. */
export function DurationField({
  id,
  label: text,
  value,
  onChange,
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string[];
}) {
  const parsed = parseDuration(value);
  const bad = Number.isNaN(parsed);
  const hintId = `${id}-hint`;
  return (
    <div data-field="">
      <label className={label} htmlFor={id}>{text}</label>
      <input
        id={id}
        className={input}
        value={value}
        placeholder="e.g. 5:12:00"
        aria-describedby={hintId}
        aria-invalid={bad || error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          if (parsed !== null && !bad) onChange(formatDurationInput(parsed));
        }}
      />
      <p id={hintId} className={`mt-1 text-xs ${bad ? "text-red-600 dark:text-red-400" : muted}`}>
        {bad ? "Write it as 18720, 5:12:00 or 5h 12m." : "Filled in from the file when you choose one. h:mm:ss, m:ss or seconds."}
      </p>
      <FieldError messages={error} />
    </div>
  );
}

export type VideoMode = "file" | "link";

/** Video as ONE group: "Upload a file" or "Link", then the matching input, then captions
 *  (Law of proximity: the alternatives and their extras sit together). */
export function VideoSource({
  idPrefix,
  mode,
  onMode,
  url,
  onUrl,
  urlError,
  file,
  captions,
}: {
  idPrefix: string;
  mode: VideoMode;
  onMode: (m: VideoMode) => void;
  url: string;
  onUrl: (v: string) => void;
  urlError?: string[];
  /** The <FileField> for an uploaded video. */
  file: React.ReactNode;
  /** Optional captions <FileField>. */
  captions?: React.ReactNode;
}) {
  const radio = (value: VideoMode, text: string) => (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300 sm:min-h-8">
      <input
        type="radio"
        name={`${idPrefix}-video-mode`}
        className="h-4 w-4"
        checked={mode === value}
        onChange={() => onMode(value)}
      />
      {text}
    </label>
  );
  return (
    <fieldset className="space-y-3 rounded-md bg-zinc-50 p-3 dark:bg-zinc-950/40">
      <legend className="sr-only">Video</legend>
      <div className="flex flex-wrap items-center gap-x-5">
        <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300" aria-hidden="true">Video (watch):</span>
        {radio("file", "Upload a file")}
        {radio("link", "Link (YouTube or CDN)")}
      </div>
      {mode === "file" ? (
        file
      ) : (
        <div data-field="">
          <label className={label} htmlFor={`${idPrefix}-vurl`}>Video link</label>
          <input
            id={`${idPrefix}-vurl`}
            type="url"
            className={input}
            value={url}
            placeholder="https://youtu.be/…  or  https://cdn.example.com/clip.mp4"
            aria-invalid={urlError ? true : undefined}
            onChange={(e) => onUrl(e.target.value)}
          />
          {url.trim() && (
            <p className={`mt-1 text-xs ${muted}`}>
              {isYouTube(url)
                ? "Recognised as a YouTube link: it plays in an embedded player."
                : "Will be served as a direct video source."}
            </p>
          )}
          <FieldError messages={urlError} />
        </div>
      )}
      {captions}
    </fieldset>
  );
}
