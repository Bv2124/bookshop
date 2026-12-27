// A tiny app-wide toast bus: `toast("Saved")` from anywhere, rendered by
// <Toaster /> (mounted once in the root layout). No context or provider needed,
// so it works from deep inside dynamically loaded components too.

/** A toast action: either a link (`href`) or a callback (`onClick`, e.g. "Undo"). */
export type ToastAction =
  | { label: string; href: string; onClick?: never }
  | { label: string; onClick: () => void; href?: never };

export type ToastTone = "default" | "success" | "error";

export interface ToastMessage {
  id: number;
  text: string;
  /** Optional link or button shown next to the text (e.g. "Create account", "Undo"). */
  action?: ToastAction;
  /** How long it stays, in ms. */
  duration: number;
  tone: ToastTone;
}

export const TOAST_EVENT = "vaasi:toast";
let nextId = 1;

export function toast(
  text: string,
  opts: { action?: ToastAction; duration?: number; tone?: ToastTone } = {}
): void {
  if (typeof window === "undefined") return;
  const detail: ToastMessage = {
    id: nextId++,
    text,
    action: opts.action,
    // Undo toasts need a little longer to be usable.
    duration: opts.duration ?? (opts.action?.onClick ? 7000 : 5000),
    tone: opts.tone ?? "default",
  };
  window.dispatchEvent(new CustomEvent<ToastMessage>(TOAST_EVENT, { detail }));
}
