import { describe, expect, it } from "vitest";
import { activityHref, activityLine, formatCount } from "./href";
import { plainText } from "./plain";

// AC-51 · what an activity item shows and where it opens (docs/screens.md SCR-11).
const WS = "b0000000-0000-4000-8000-000000000001";
const CH = "c0000000-0000-4000-8000-000000000001";
const MSG = "11111111-1111-4111-8111-111111111111";
const PARENT = "22222222-2222-4222-8222-222222222222";
const PRIYA = "a0000000-0000-4000-8000-000000000002";

describe("activityHref", () => {
  it("AC-51 c1 · a top-level message opens its channel at that message (Slice 10's jump)", () => {
    expect(activityHref(WS, { channelId: CH, id: MSG, parentId: null })).toBe(
      `/w/${WS}/c/${CH}?at=${MSG}`,
    );
  });

  it("AC-51 c1 · a reply opens its thread with the reply marked", () => {
    expect(activityHref(WS, { channelId: CH, id: MSG, parentId: PARENT })).toBe(
      `/w/${WS}/c/${CH}?at=${PARENT}&thread=${PARENT}&reply=${MSG}`,
    );
  });
});

describe("plainText", () => {
  const names = new Map([[PRIYA, "Priya Nair"]]);

  it("AC-51 c1 · shows a mention token as @Name", () => {
    expect(plainText(`hello <@${PRIYA}>, welcome`, names)).toBe("hello @Priya Nair, welcome");
  });

  it("AC-51 c1 · shows a mention of someone it can't name as @someone", () => {
    expect(plainText("hi <@33333333-3333-4333-8333-333333333333>", names)).toBe("hi @someone");
  });

  it("AC-51 c1 · leaves markup as text (never HTML, security rule 7)", () => {
    expect(plainText("<b>bold</b> <img src=x onerror=alert(1)>", names)).toBe(
      "<b>bold</b> <img src=x onerror=alert(1)>",
    );
  });

  it("AC-51 c1 · collapses whitespace and line breaks", () => {
    expect(plainText("a\n\n  b\tc", names)).toBe("a b c");
  });

  it("AC-52 c1 · cuts at the limit with an ellipsis, on a word where it can", () => {
    const text = plainText("word ".repeat(100), names, 20);
    expect(text.length).toBeLessThanOrEqual(21);
    expect(text.endsWith("…")).toBe(true);
    expect(text).toBe("word word word word…");
  });

  it("AC-52 c1 · short text is returned whole", () => {
    expect(plainText("short", names, 20)).toBe("short");
  });
});

describe("activityLine", () => {
  it("AC-51 c1 · says who and where for each kind", () => {
    expect(
      activityLine({ kind: "mention", author: "Priya", where: "#general", conversation: false }),
    ).toBe("Priya mentioned you in #general");
    expect(activityLine({ kind: "dm", author: "Priya", where: "Priya", conversation: true })).toBe(
      "Priya sent you a direct message",
    );
    expect(
      activityLine({
        kind: "dm",
        author: "Priya",
        where: "Priya, Vikram",
        conversation: true,
        group: true,
      }),
    ).toBe("Priya wrote in Priya, Vikram");
    expect(
      activityLine({ kind: "reply", author: "Priya", where: "#general", conversation: false }),
    ).toBe("Priya replied in #general");
    expect(
      activityLine({ kind: "reply", author: "Priya", where: "Priya", conversation: true }),
    ).toBe("Priya replied in a conversation");
  });

  it("AC-51 c1 · a person the viewer can't see is 'Someone'", () => {
    expect(
      activityLine({ kind: "mention", author: null, where: "#general", conversation: false }),
    ).toBe("Someone mentioned you in #general");
  });
});

describe("formatCount", () => {
  it("AC-51 c2 · shows the count, and 99+ above 99", () => {
    expect(formatCount(0)).toBe("0");
    expect(formatCount(99)).toBe("99");
    expect(formatCount(100)).toBe("99+");
  });
});
