/**
 * Point a media element at a new URL without losing the listener's place.
 *
 * Returns false (and changes nothing) when the element already uses that URL:
 * the failure is then not an expired ticket, and retrying would loop.
 */
export function swapSource(el: HTMLMediaElement, url: string): boolean {
  if (el.getAttribute("src") === url) return false;
  const position = el.currentTime;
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
