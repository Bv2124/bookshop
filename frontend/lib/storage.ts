// localStorage wrapper that never throws.
//
// Safari private mode, storage-blocking extensions and some corporate
// browsers throw on *access* to window.localStorage; on the server it doesn't
// exist at all. Every read/write in the app goes through here so a missing
// store degrades to "nothing remembered" instead of a blank page.

function store(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export const safeStorage = {
  /** The stored value, or null when missing or storage is unavailable. */
  get(key: string): string | null {
    try {
      return store()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  /** Store a value; silently a no-op when storage is unavailable or full. */
  set(key: string, value: string): void {
    try {
      store()?.setItem(key, value);
    } catch {
      // Quota exceeded or storage blocked — forget it.
    }
  },
  remove(key: string): void {
    try {
      store()?.removeItem(key);
    } catch {
      // Storage blocked — nothing to remove.
    }
  },
};
