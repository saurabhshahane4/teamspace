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

export interface OwnStatus {
  /** Keyboard, pointer or focus input (see IdleTimer). */
  input(): void;
  /** SCR-10's choice (ADR-0014). */
  choose(status: PresenceStatus): void;
  /** What this tab tracks on workspace:{id}. */
  status(): PresenceStatus;
  /** What SCR-10 shows as chosen. */
  chosen(): PresenceStatus;
  stop(): void;
}

/**
 * The status this tab tracks (ADR-0014): a chosen away holds through input until online is
 * chosen; online hands control back to the idle timer. `onChange` is called on each change.
 */
export function createOwnStatus(
  onChange: (status: PresenceStatus) => void,
  options: { idleMs?: number; timers?: Timers } = {},
): OwnStatus {
  let chosen: PresenceStatus = "online";
  let last: PresenceStatus = "online";
  const current = (): PresenceStatus => (chosen === "away" ? "away" : timer.status());
  const emit = () => {
    const status = current();
    if (status === last) return;
    last = status;
    onChange(status);
  };
  const timer = createIdleTimer(emit, options);
  return {
    input() {
      timer.input();
      emit();
    },
    choose(status) {
      chosen = status;
      if (status === "online") timer.input();
      emit();
    },
    status: current,
    chosen: () => chosen,
    stop: timer.stop,
  };
}
