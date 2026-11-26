import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE_MS, createIdleTimer } from "./idle";

// Slice 6 PR 3 · 3.5. ADR-0008: away is computed on the client after 10 minutes without input.

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("idle timer", () => {
  it("AC-24 · the idle timer reports away after 10 minutes without input and online on the next input", () => {
    const changes: string[] = [];
    const timer = createIdleTimer((status) => changes.push(status));
    expect(IDLE_MS).toBe(10 * 60 * 1000);
    expect(timer.status()).toBe("online");

    vi.advanceTimersByTime(IDLE_MS - 1);
    expect(timer.status()).toBe("online");
    vi.advanceTimersByTime(1);
    expect(timer.status()).toBe("away");
    expect(changes).toEqual(["away"]);

    timer.input();
    expect(timer.status()).toBe("online");
    expect(changes).toEqual(["away", "online"]);
    timer.stop();
  });

  it("AC-24 · input restarts the 10 minutes, and input while online reports nothing", () => {
    const changes: string[] = [];
    const timer = createIdleTimer((status) => changes.push(status));

    vi.advanceTimersByTime(9 * 60 * 1000);
    timer.input();
    vi.advanceTimersByTime(9 * 60 * 1000);
    expect(timer.status()).toBe("online");
    expect(changes).toEqual([]);

    vi.advanceTimersByTime(60 * 1000);
    expect(timer.status()).toBe("away");
    timer.stop();
  });

  it("stop() cancels the pending away", () => {
    const changes: string[] = [];
    const timer = createIdleTimer((status) => changes.push(status));
    timer.stop();
    vi.advanceTimersByTime(IDLE_MS * 2);
    expect(changes).toEqual([]);
  });
});
