import { describe, expect, it } from "vitest";
import { parsePinChanged, parseSavedChanged, PIN_LIMIT, SAVED_LIMIT, systemLine } from "./pins";

// AC-60, AC-61, AC-64 · the events and limits of pins, saved items and system lines (docs/api.md §6).
const ID = "a0000000-0000-4000-8000-000000000002";

describe("limits", () => {
  it("AC-60 c7 · 100 pins per conversation, AC-61 c7 · 500 saved per person", () => {
    expect(PIN_LIMIT).toBe(100);
    expect(SAVED_LIMIT).toBe(500);
  });
});

describe("events", () => {
  it("AC-60 c8 · pin.changed keeps its keys and drops Realtime's id", () => {
    expect(parsePinChanged({ type: "pin.changed", messageId: ID, v: 1, id: "x" })).toEqual({
      type: "pin.changed",
      messageId: ID,
      v: 1,
    });
    expect(parsePinChanged({ type: "pin.changed", messageId: "no", v: 1 })).toBeNull();
    expect(parsePinChanged({ type: "saved.changed", messageId: ID, v: 1 })).toBeNull();
    expect(parsePinChanged(undefined)).toBeNull();
  });

  it("AC-61 c8 · saved.changed likewise", () => {
    expect(parseSavedChanged({ type: "saved.changed", messageId: ID, v: 1, id: "x" })).toEqual({
      type: "saved.changed",
      messageId: ID,
      v: 1,
    });
    expect(parseSavedChanged({ type: "pin.changed", messageId: ID, v: 1 })).toBeNull();
  });
});
