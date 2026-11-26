import type { PresenceStatus } from "@/lib/contracts/realtime";

// AC-24 · ADR-0008: away is computed on the client after 10 minutes without keyboard, pointer or
// focus input, and online again on the next input. The caller wires the DOM events to `input()`
// and tracks the reported status on workspace:{id}.

export const IDLE_MS = 10 * 60 * 1000;

interface Timers {
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (handle: never) => void;
}

export interface IdleTimer {
  /** Keyboard, pointer or focus input: back to online, and the 10 minutes start again. */
  input(): void;
  status(): PresenceStatus;
  stop(): void;
}

/** Starts online. `onChange` is called on each change of status, not on every input. */
export function createIdleTimer(
  onChange: (status: PresenceStatus) => void,
  { idleMs = IDLE_MS, timers = globalThis as Timers }: { idleMs?: number; timers?: Timers } = {},
): IdleTimer {
  let status: PresenceStatus = "online";
  let handle: unknown = null;

  const clear = () => {
    if (handle !== null) timers.clearTimeout(handle as never);
    handle = null;
  };
  const schedule = () => {
    clear();
    handle = timers.setTimeout(() => {
      handle = null;
      status = "away";
      onChange(status);
    }, idleMs);
  };

  schedule();
  return {
    input() {
      schedule();
      if (status === "away") {
        status = "online";
        onChange(status);
      }
    },
    status: () => status,
    stop: clear,
  };
}
