"use client";

import { useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { sampleUrl } from "@/lib/api";

// Same worker setup as SampleReader / PdfReader.
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

/**
 * The first page of a book's free sample, rendered inline (no dialog). Sized to its
 * container. Calls `onError` when the sample can't be loaded so the caller can
 * fall back to something else.
 */
export default function SamplePage({
  bookId,
  title,
  onError,
  maxWidth = 360,
}: {
  bookId: number;
  title: string;
  onError?: () => void;
  maxWidth?: number;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(280);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(200, Math.min(maxWidth, Math.floor(el.clientWidth))));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [maxWidth]);

  return (
    <div ref={boxRef} className="flex w-full justify-center">
      <div
        className="relative overflow-hidden rounded-md bg-white shadow-2xl ring-1 ring-black/10"
        style={{ width, minHeight: ready ? undefined : Math.round(width * 1.3) }}
        aria-label={`Page 1 of ${title}`}
        role="img"
      >
        {!ready && <div aria-hidden className="absolute inset-0 animate-pulse bg-zinc-100" />}
        <Document file={sampleUrl(bookId)} onLoadError={() => onError?.()} loading={null} error={null}>
          <Page
            pageNumber={1}
            width={width}
            renderTextLayer={false}
            renderAnnotationLayer={false}
            loading={null}
            onRenderSuccess={() => setReady(true)}
            onRenderError={() => onError?.()}
          />
        </Document>
      </div>
    </div>
  );
}
