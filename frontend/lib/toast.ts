// A tiny app-wide toast bus: `toast("Saved")` from anywhere, rendered by
// <Toaster /> (mounted once in the root layout). No context or provider needed,
// so it works from deep inside dynamically loaded components too.

export interface ToastAction {
  label: string;
  href: string;
}

export interface ToastMessage {
  id: number;
  text: string;
  /** Optional link shown next to the text (e.g. "Create account"). */
  action?: ToastAction;
  /** How long it stays, in ms. */
  duration: number;
}

export const TOAST_EVENT = "vaasi:toast";
let nextId = 1;

export function toast(text: string, opts: { action?: ToastAction; duration?: number } = {}): void {
  if (typeof window === "undefined") return;
  const detail: ToastMessage = { id: nextId++, text, action: opts.action, duration: opts.duration ?? 5000 };
  window.dispatchEvent(new CustomEvent<ToastMessage>(TOAST_EVENT, { detail }));
}
