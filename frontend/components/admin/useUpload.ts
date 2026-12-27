"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { UploadOptions, UploadProgress } from "@/lib/upload";

/**
 * Runs one upload at a time with progress and a Cancel handle.
 * `run(send)` passes the progress/abort options to the sender and resolves with
 * its result; a cancel rejects with UploadCancelled (see lib/upload.ts).
 */
export function useUpload() {
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const ctrl = useRef<AbortController | null>(null);

  // Leaving the page mid-upload aborts it instead of leaking the request.
  useEffect(() => () => ctrl.current?.abort(), []);

  const run = useCallback(async <T,>(send: (opts: UploadOptions) => Promise<T>): Promise<T> => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setProgress({ loaded: 0, total: 0 });
    try {
      return await send({ signal: c.signal, onProgress: setProgress });
    } finally {
      if (ctrl.current === c) ctrl.current = null;
      setProgress(null);
    }
  }, []);

  const cancel = useCallback(() => ctrl.current?.abort(), []);

  const pct = progress && progress.total ? (progress.loaded / progress.total) * 100 : progress ? 0 : undefined;
  return { run, cancel, progress, pct };
}
