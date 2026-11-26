import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TYPING_EXPIRY_MS,
  TYPING_SEND_MS,
  createTypingList,
  createTypingSender,
  typingLabel,
} from "./typing";

// Slice 6 PR 3 · 3.5. ADR-0003 and api.md §5: one typing event every 3 s at most while the
// composer has text; receivers drop a person after 5 s without a refresh or when their message
// arrives. Labels from screens.md SCR-04.

const ARJUN = "a0000000-0000-4000-8000-000000000001";
const VIKRAM = "a0000000-0000-4000-8000-000000000004";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("typing", () => {
  it("AC-25 · typing sends at most once every 3 s and a person drops off after 5 s or when their message arrives", () => {
    expect(TYPING_SEND_MS).toBe(3000);
    expect(TYPING_EXPIRY_MS).toBe(5000);

    // Sender side.
    const send = vi.fn();
    const typed = createTypingSender(send);
    typed("H");
    typed("He");
    typed("Hel");
    expect(send).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2999);
    typed("Hell");
    expect(send).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    typed("Hello");
    expect(send).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(TYPING_SEND_MS);
    typed(""); // an empty composer sends nothing
    typed("   ");
    expect(send).toHaveBeenCalledTimes(2);

    // Receiver side.
    const seen: string[][] = [];
    const list = createTypingList((ids) => seen.push(ids));
    list.typing(VIKRAM);
    expect(list.current()).toEqual([VIKRAM]);
    vi.advanceTimersByTime(4000);
    list.typing(VIKRAM); // a refresh keeps him for another 5 s
    vi.advanceTimersByTime(4000);
    expect(list.current()).toEqual([VIKRAM]);
    vi.advanceTimersByTime(1000);
    expect(list.current()).toEqual([]);

    list.typing(ARJUN);
    list.messageFrom(ARJUN);
    expect(list.current()).toEqual([]);
    expect(seen.at(-1)).toEqual([]);
    list.stop();
  });

  it("AC-25 · the label names one person, or says several", () => {
    expect(typingLabel([])).toBe("");
    expect(typingLabel(["Arjun"])).toBe("Arjun is typing…");
    expect(typingLabel(["Arjun", "Vikram"])).toBe("Several people are typing…");
  });
});
