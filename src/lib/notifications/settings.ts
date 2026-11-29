// AC-52 · the opt-in lives in this browser (Q-S11-9): the permission is per browser, so is the
// choice. Every read and write is guarded, because storage can be missing or throw (private windows,
// blocked site data); then nothing is remembered and the prompt simply shows again.

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type NotifyPref = "on" | "off";

const prefKey = (userId: string) => `teamspace:notifications:${userId}`;
const promptKey = (userId: string) => `teamspace:notifications-prompt:${userId}`;

/** The browser's storage, or null when it isn't there. */
export function safeStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readPref(storage: StorageLike | null, userId: string): NotifyPref | null {
  try {
    const value = storage?.getItem(prefKey(userId));
    return value === "on" || value === "off" ? value : null;
  } catch {
    return null;
  }
}

export function writePref(storage: StorageLike | null, userId: string, value: NotifyPref) {
  try {
    storage?.setItem(prefKey(userId), value);
  } catch {
    // Not remembered; the prompt shows again next time.
  }
}

export function promptDismissed(storage: StorageLike | null, userId: string): boolean {
  try {
    return storage?.getItem(promptKey(userId)) === "dismissed";
  } catch {
    return false;
  }
}

export function dismissPrompt(storage: StorageLike | null, userId: string) {
  try {
    storage?.setItem(promptKey(userId), "dismissed");
  } catch {
    // Not remembered.
  }
}

/**
 * The banner shows while the person hasn't answered, hasn't said "Not now", and the browser can
 * still ask: a permission granted earlier (for another person on this browser) still needs this
 * person's own "Turn on".
 */
export function shouldPrompt({
  permission,
  pref,
  dismissed,
}: {
  permission: "granted" | "denied" | "default" | "unsupported";
  pref: NotifyPref | null;
  dismissed: boolean;
}): boolean {
  if (permission === "denied" || permission === "unsupported") return false;
  return pref === null && !dismissed;
}
