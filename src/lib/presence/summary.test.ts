import { describe, expect, it } from "vitest";
import { presenceOf, summarisePresence } from "./summary";

// Slice 6 PR 5 · 5.1. ADR-0008 and ADR-0014: each signed-in tab tracks { userId, status } on
// workspace:{id}; a person is online when any of their tabs is, and away with no entry at all.

const VIKRAM = "a0000000-0000-4000-8000-000000000004";
const PRIYA = "a0000000-0000-4000-8000-000000000002";
const ARJUN = "a0000000-0000-4000-8000-000000000001";

describe("presence summary", () => {
  it("AC-24 · a person is online if any of their tabs is online, away otherwise, and away with no entry", () => {
    const summary = summarisePresence({
      [VIKRAM]: [
        { userId: VIKRAM, status: "away", presence_ref: "1" },
        { userId: VIKRAM, status: "online", presence_ref: "2" },
      ],
      [PRIYA]: [{ userId: PRIYA, status: "away", presence_ref: "3" }],
    });
    expect(presenceOf(summary, VIKRAM, true)).toBe("online");
    expect(presenceOf(summary, PRIYA, true)).toBe("away");
    expect(presenceOf(summary, ARJUN, true)).toBe("away");
  });

  it("AC-24 · entries that don't match the contract are ignored", () => {
    const summary = summarisePresence({
      [VIKRAM]: [{ userId: VIKRAM, status: "busy", presence_ref: "1" }],
      [PRIYA]: [{ userId: "not-a-uuid", status: "online", presence_ref: "2" }],
      // An entry is read by its own userId, not the key it was tracked under.
      [ARJUN]: [{ userId: PRIYA, status: "online", presence_ref: "3" }],
    });
    expect(presenceOf(summary, VIKRAM, true)).toBe("away");
    expect(presenceOf(summary, PRIYA, true)).toBe("online");
    expect(presenceOf(summary, ARJUN, true)).toBe("away");
  });

  it("NFR-Reconnect · presence is greyed (none) while the viewer's own connection is down", () => {
    const summary = summarisePresence({
      [VIKRAM]: [{ userId: VIKRAM, status: "online", presence_ref: "1" }],
    });
    expect(presenceOf(summary, VIKRAM, false)).toBe("none");
    expect(presenceOf(summary, PRIYA, false)).toBe("none");
  });
});
