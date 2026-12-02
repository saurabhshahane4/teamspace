import { describe, expect, it } from "vitest";
import {
  addToast,
  dismissToast,
  MAX_TOASTS,
  pauseClock,
  resumeClock,
  startClock,
  timeLeft,
  TOAST_MS,
  type Toast,
} from "./queue";

// AC-100 · the toast queue and its timer, as pure functions; ToastProvider only wires them to React.

const toast = (id: string, extra: Partial<Toast> = {}): Toast => ({
  id,
  message: `toast ${id}`,
  tone: "info",
  ...extra,
});

describe("AC-100 · toast queue", () => {
  it("AC-100 c1 · toasts show oldest first; at most 3 at once, the oldest goes first", () => {
    let state: Toast[] = [];
    for (const id of ["a", "b", "c"]) state = addToast(state, toast(id));
    expect(state.map((t) => t.id)).toEqual(["a", "b", "c"]);
    state = addToast(state, toast("d"));
    expect(MAX_TOASTS).toBe(3);
    expect(state.map((t) => t.id)).toEqual(["b", "c", "d"]);
  });

  it("AC-100 c2 · the same id replaces its toast in place instead of stacking", () => {
    let state = addToast([], toast("a"));
    state = addToast(state, toast("b"));
    state = addToast(state, toast("a", { message: "again" }));
    expect(state.map((t) => [t.id, t.message])).toEqual([
      ["a", "again"],
      ["b", "toast b"],
    ]);
  });

  it("AC-100 c3 · dismissing removes one toast and leaves the rest", () => {
    const state = [toast("a"), toast("b")];
    expect(dismissToast(state, "a").map((t) => t.id)).toEqual(["b"]);
    expect(dismissToast(state, "zzz")).toBe(state);
  });
});

describe("AC-100 · toast timer", () => {
  it("AC-100 c4 · a toast lasts 5 seconds", () => {
    expect(TOAST_MS).toBe(5_000);
    const clock = startClock(TOAST_MS, 1_000);
    expect(timeLeft(clock, 1_000)).toBe(5_000);
    expect(timeLeft(clock, 4_000)).toBe(2_000);
    expect(timeLeft(clock, 9_000)).toBe(0);
  });

  it("AC-100 c5 · hover or focus pauses the countdown; leaving resumes it where it stopped", () => {
    let clock = startClock(TOAST_MS, 0);
    clock = pauseClock(clock, 2_000);
    expect(timeLeft(clock, 60_000)).toBe(3_000); // paused: time doesn't run
    clock = pauseClock(clock, 70_000); // pausing twice changes nothing
    expect(timeLeft(clock, 80_000)).toBe(3_000);
    clock = resumeClock(clock, 100_000);
    expect(timeLeft(clock, 101_000)).toBe(2_000);
    clock = resumeClock(clock, 101_500); // resuming a running clock changes nothing
    expect(timeLeft(clock, 103_000)).toBe(0);
  });
});
