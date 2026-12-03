import { describe, expect, it } from "vitest";
import { dmTabCount, matchesFilter, previewLine, shortWhen } from "./dms-tab";

const VIEWER = "11111111-1111-4111-8111-111111111111";
const VIKRAM = "22222222-2222-4222-8222-222222222222";
const MEERA = "33333333-3333-4333-8333-333333333333";
const names = new Map([
  [VIEWER, "Priya"],
  [VIKRAM, "Vikram"],
  [MEERA, "Meera"],
]);

describe("the DMs tab's count (AC-110, TL-10)", () => {
  it("AC-110 c3 · unread in direct messages that aren't muted, plus mentions in muted ones; channels don't count", () => {
    const unread = { dm1: 3, dm2: 2, dm3: 0, chan: 9 };
    const mentions = { dm1: 0, dm2: 1, dm3: 0, chan: 4 };
    const muted = new Set(["dm2"]);
    expect(dmTabCount(unread, mentions, muted, ["dm1", "dm2", "dm3"])).toBe(4);
    expect(dmTabCount(unread, mentions, new Set(), ["dm1", "dm2", "dm3"])).toBe(5);
    expect(dmTabCount({}, {}, new Set(), [])).toBe(0);
  });

  it("AC-110 c4 · a mention in a thread reply (no unread top-level message) still counts", () => {
    expect(dmTabCount({ dm1: 0 }, { dm1: 2 }, new Set(), ["dm1"])).toBe(2);
  });
});

describe("the DMs tab's preview line (AC-113)", () => {
  it("AC-113 c1 · the person's own message starts with 'You: '; a one-to-one's other side has no prefix", () => {
    expect(
      previewLine({ body: "On my way", authorId: VIEWER, viewerId: VIEWER, group: false, names }),
    ).toBe("You: On my way");
    expect(
      previewLine({ body: "Build notes", authorId: VIKRAM, viewerId: VIEWER, group: false, names }),
    ).toBe("Build notes");
  });

  it("AC-113 c2 · in a group the author's name comes first; mentions read @Name, and markup stays text", () => {
    expect(
      previewLine({
        body: `<@${VIEWER}> see   <b>this</b>\nnow`,
        authorId: MEERA,
        viewerId: VIEWER,
        group: true,
        names,
      }),
    ).toBe("Meera: @Priya see <b>this</b> now");
    expect(
      previewLine({ body: "hi", authorId: "gone", viewerId: VIEWER, group: true, names }),
    ).toBe("Someone: hi");
  });

  it("AC-113 c3 · a message with files only reads 'Attachment'; no message is null", () => {
    expect(
      previewLine({ body: "  ", authorId: VIKRAM, viewerId: VIEWER, group: false, names }),
    ).toBe("Attachment");
    expect(previewLine(null)).toBeNull();
  });
});

describe("the DMs tab's time label (AC-113)", () => {
  const now = new Date(2026, 11, 3, 15, 0);
  it("AC-113 c4 · the time today, Yesterday, the weekday within a week, else the date", () => {
    expect(shortWhen(new Date(2026, 11, 3, 10, 48), now, "en-US")).toBe("10:48 AM");
    expect(shortWhen(new Date(2026, 11, 2, 23, 59), now, "en-US")).toBe("Yesterday");
    expect(shortWhen(new Date(2026, 10, 30, 9, 0), now, "en-US")).toBe("Mon");
    expect(shortWhen(new Date(2026, 10, 26, 9, 0), now, "en-US")).toBe("Nov 26");
    expect(shortWhen(new Date(2025, 10, 26, 9, 0), now, "en-US")).toBe("Nov 26, 2025");
  });
});

describe("Find a DM (AC-113)", () => {
  it("AC-113 c5 · matches any participant's name, ignoring case and accents; empty matches all", () => {
    expect(matchesFilter("Vikram, Meera", "mee")).toBe(true);
    expect(matchesFilter("Zoë", "zoe")).toBe(true);
    expect(matchesFilter("Vikram", "arjun")).toBe(false);
    expect(matchesFilter("Vikram", "  ")).toBe(true);
  });
});
