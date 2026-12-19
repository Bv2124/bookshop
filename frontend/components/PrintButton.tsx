"use client";

import { btnPrimary } from "./ui";

/** Opens the browser's print dialog ("Save as PDF" is one of its destinations). */
export default function PrintButton({ label = "Print / Save as PDF" }: { label?: string }) {
  return (
    <button type="button" className={btnPrimary} onClick={() => window.print()}>
      <span aria-hidden="true">🖨️</span> {label}
    </button>
  );
}
