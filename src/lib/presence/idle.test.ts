import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE_MS, createIdleTimer, createOwnStatus } from "./idle";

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

// ADR-0014: a status chosen in SCR-10 is tracked like the automatic one; a chosen away holds
// until online is chosen, and online hands control back to the idle timer.
describe("own status", () => {
  it("AC-24 · a chosen away holds through input until online is chosen", () => {
    const changes: string[] = [];
    const own = createOwnStatus((status) => changes.push(status));
    expect(own.status()).toBe("online");
    expect(own.chosen()).toBe("online");

    own.choose("away");
    expect(own.status()).toBe("away");
    own.input();
    vi.advanceTimersByTime(IDLE_MS * 2);
    own.input();
    expect(own.status()).toBe("away");
    expect(changes).toEqual(["away"]);

    own.choose("online");
    expect(own.status()).toBe("online");
    expect(changes).toEqual(["away", "online"]);
    own.stop();
  });

  it("AC-24 · after choosing online the idle timer sets away again after 10 minutes", () => {
    const changes: string[] = [];
    const own = createOwnStatus((status) => changes.push(status));
    own.choose("away");
    own.choose("online");
    vi.advanceTimersByTime(IDLE_MS);
    expect(own.status()).toBe("away");
    expect(own.chosen()).toBe("online");
    own.input();
    expect(own.status()).toBe("online");
    expect(changes).toEqual(["away", "online", "away", "online"]);
    own.stop();
  });
});
