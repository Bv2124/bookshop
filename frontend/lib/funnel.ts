// Presentation helpers for the admin "Funnel" panel (GET /admin/analytics/funnel/).

/** 0.1234 -> "12.3%"; null/NaN -> "—". */
export function formatRate(rate: number | null | undefined): string {
  if (rate == null || !Number.isFinite(rate)) return "—";
  const pct = Math.round(rate * 1000) / 10;
  return `${pct}%`;
}

export const FUNNEL_LABELS: Record<string, string> = {
  view_book: "Viewed a book",
  begin_checkout: "Started checkout",
  purchase: "Purchased",
  sample_open: "Opened a free sample",
  sample_end: "Read to the end of it",
  sample_cta: "Clicked the button at the end",
};

export function funnelLabel(name: string): string {
  return FUNNEL_LABELS[name] ?? name.replace(/_/g, " ");
}

/** Bar width (0-100) of a step relative to the largest step. */
export function barWidth(visitors: number, max: number): number {
  if (max <= 0 || visitors <= 0) return 0;
  return Math.max(2, Math.min(100, Math.round((visitors / max) * 100)));
}

/** True when no step has any visitor (nothing to chart yet). */
export function funnelIsEmpty(steps: { visitors: number }[]): boolean {
  return steps.every((s) => s.visitors === 0);
}
