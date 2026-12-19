// Which user is signed in, as far as offline storage is concerned. Kept outside
// React so lib/api.ts, lib/offline.ts and the media hooks can read it. Everything
// stored on the device is keyed by this id, so two accounts never mix.

import { safeStorage } from "./storage";

const UID_KEY = "vaasi_uid";

let current: number | null = null;

export function getSessionUserId(): number | null {
  return current;
}

/** Set (or, with null, suspend) the active user. The persisted id is kept on
 *  suspend, so a later sign-in as someone ELSE can still purge the old data. */
export function setSessionUserId(id: number | null): void {
  current = id;
  if (id !== null) safeStorage.set(UID_KEY, String(id));
}

/** The user id whose data is (or may be) stored on this device. */
export function getPersistedUserId(): number | null {
  const raw = safeStorage.get(UID_KEY);
  const n = raw === null ? NaN : Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function forgetPersistedUser(): void {
  safeStorage.remove(UID_KEY);
}
