// AC-100 · toasts: a short notice for an action that finishes without a visible change of its own
// (docs/decisions.md VP-4). Pure state; `ToastProvider` renders it.

/** How long a toast stays, not counting time paused under the pointer or focus. */
export const TOAST_MS = 5_000;
/** At most this many show at once; a newer one pushes the oldest out. */
export const MAX_TOASTS = 3;

export interface Toast {
  /** Stable for one kind of notice (say `saved:<messageId>`), so a repeat replaces it. */
  id: string;
  message: string;
  tone: "info" | "error";
  /** "Undo" for a reversible action. */
  action?: { label: string; run: () => void };
}

/** Adds a toast at the end (or replaces the one with its id in place), keeping the newest 3. */
export function addToast(toasts: readonly Toast[], toast: Toast): Toast[] {
  const at = toasts.findIndex((t) => t.id === toast.id);
  if (at !== -1) return toasts.with(at, toast);
  return [...toasts, toast].slice(-MAX_TOASTS);
}

export function dismissToast<T extends readonly Toast[]>(toasts: T, id: string): T | Toast[] {
  return toasts.some((t) => t.id === id) ? toasts.filter((t) => t.id !== id) : toasts;
}

/** A countdown that can pause: `startedAt` is null while paused. */
export interface Clock {
  remaining: number;
  startedAt: number | null;
}

export const startClock = (ms: number, now: number): Clock => ({ remaining: ms, startedAt: now });

export function timeLeft(clock: Clock, now: number): number {
  if (clock.startedAt === null) return clock.remaining;
  return Math.max(0, clock.remaining - (now - clock.startedAt));
}

export function pauseClock(clock: Clock, now: number): Clock {
  if (clock.startedAt === null) return clock;
  return { remaining: timeLeft(clock, now), startedAt: null };
}

export function resumeClock(clock: Clock, now: number): Clock {
  if (clock.startedAt !== null) return clock;
  return { remaining: clock.remaining, startedAt: now };
}
