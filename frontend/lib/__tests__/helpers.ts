// Minimal browser stand-ins for the "node" test environment.

/** An in-memory Storage. */
export function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    key: (i: number) => Array.from(data.keys())[i] ?? null,
    removeItem: (k: string) => void data.delete(k),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
  };
}

/** Install a fake `window` (an EventTarget) whose localStorage is the given
 *  store, or a getter (pass one that throws to simulate blocked storage). */
export function installWindow(localStorage: Storage | (() => Storage)): EventTarget {
  const win = new EventTarget();
  Object.defineProperty(win, "localStorage", {
    configurable: true,
    get: typeof localStorage === "function" ? localStorage : () => localStorage,
  });
  (globalThis as { window?: unknown }).window = win;
  return win;
}

export function removeWindow(): void {
  delete (globalThis as { window?: unknown }).window;
}
