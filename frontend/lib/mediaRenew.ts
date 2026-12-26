/** Where each element was when it last reloaded the URL it already had. */
const reloadedAt = new WeakMap<HTMLMediaElement, number>();

/**
 * Point a failed media element at a current URL without losing the listener's
 * place.
 *
 * The URL can be the one already in use (tickets are reused for a while). That
 * is worth one reload when the stream broke off (MediaError 2 network, or 3
 * decode, which is how a cut-off response can show up). Returns false (and
 * changes nothing) for other errors, or if it fails again at the same place, so
 * a broken file cannot loop.
 */
export function swapSource(el: HTMLMediaElement, url: string): boolean {
  const position = el.currentTime;
  if (el.getAttribute("src") === url) {
    const code = el.error?.code;
    if (code !== 2 && code !== 3) return false;
    const last = reloadedAt.get(el);
    if (last !== undefined && Math.abs(position - last) < 1) return false;
    reloadedAt.set(el, position);
  }
  const rate = el.playbackRate;
  const resume = !el.paused;
  el.addEventListener(
    "loadedmetadata",
    () => {
      el.currentTime = position;
      el.playbackRate = rate;
      if (resume) el.play().catch(() => {});
    },
    { once: true }
  );
  el.src = url;
  return true;
}
