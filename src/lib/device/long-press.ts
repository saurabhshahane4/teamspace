// AC-105 · long-press on a message (docs/decisions.md MR-5): a touch held for 500 ms without moving
// more than 10 px opens the message's action sheet. Presses that start on a link, in a code block,
// on a control or inside a dialog are the browser's (text selection, the link's own menu). Pure:
// the timer is the only side effect, so it is tested with fake timers.

export const LONG_PRESS_MS = 500;
export const LONG_PRESS_SLOP = 10;

/** Where a long press is left to the browser or the control itself. */
const LEFT_ALONE =
  "a, pre, code, button, input, textarea, select, label, [contenteditable], dialog";

export interface PressStart {
  pointerType: string;
  clientX: number;
  clientY: number;
  target: EventTarget | null;
}

/** Whether a press may become a long press: a finger, not on a link, code or control. */
export function startsLongPress(event: PressStart): boolean {
  if (event.pointerType !== "touch") return false;
  const target = event.target as Element | null;
  if (!target || typeof target.closest !== "function") return false;
  return target.closest(LEFT_ALONE) === null;
}

export function createLongPress({
  onLongPress,
  ms = LONG_PRESS_MS,
  slop = LONG_PRESS_SLOP,
}: {
  onLongPress: () => void;
  ms?: number;
  slop?: number;
}) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let origin: { x: number; y: number } | null = null;
  let fired = false;

  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    origin = null;
  };

  return {
    down(event: PressStart) {
      stop();
      fired = false;
      if (!startsLongPress(event)) return;
      origin = { x: event.clientX, y: event.clientY };
      timer = setTimeout(() => {
        timer = null;
        origin = null;
        fired = true;
        onLongPress();
      }, ms);
    },
    move(event: { clientX: number; clientY: number }) {
      if (!origin) return;
      if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > slop) stop();
    },
    up() {
      stop();
    },
    cancel() {
      stop();
    },
    /** True once after a long press fired: the click that ends it must not also act. */
    consumeClick(): boolean {
      const was = fired;
      fired = false;
      return was;
    },
  };
}

/** Short haptic feedback where the browser supports it (Android Chrome; not iOS Safari). */
export function buzz() {
  try {
    navigator.vibrate?.(10);
  } catch {
    // Not allowed here: no feedback, nothing else changes.
  }
}
