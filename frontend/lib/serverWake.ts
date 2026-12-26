// Tracks whether the API looks like it is waking up from sleep (Render's free tier
// stops the backend after ~15 min idle and takes 30-60 s to start again). lib/api.ts
// reports slow / retried reads and answers; ServerWakeNotice shows a calm message
// instead of grey boxes that never explain themselves.

type Listener = () => void;

let waking = false;
const listeners = new Set<Listener>();

function set(next: boolean): void {
  if (waking === next) return;
  waking = next;
  for (const l of listeners) l();
}

/** A read is taking long or was retried because the server did not answer. */
export function markServerSlow(): void {
  set(true);
}

/** Any real answer from the server (success or a normal error) means it is up. */
export function markServerAnswered(): void {
  set(false);
}

export function isServerWaking(): boolean {
  return waking;
}

export function subscribeServerWake(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
