import { describe, expect, it } from "vitest";
import { mentionIds, toBody, toParts } from "./parts";

// ADR-0007 · a message body is plain text with <@user_id> mention tokens. Parts are rendered as
// text nodes only (security rule 7), so nothing here produces HTML.
const PRIYA = "a0000000-0000-4000-8000-000000000002";
const VIKRAM = "a0000000-0000-4000-8000-000000000004";

describe("toParts", () => {
  it("AC-22 · toParts splits mention tokens and leaves angle brackets in text as text", () => {
    expect(toParts(`Hi <@${PRIYA}>, is 3 < 4 and <b>bold</b>? cc <@${VIKRAM}>`)).toEqual([
      { type: "text", text: "Hi " },
      { type: "mention", userId: PRIYA },
      { type: "text", text: ", is 3 < 4 and <b>bold</b>? cc " },
      { type: "mention", userId: VIKRAM },
    ]);
  });

  it("AC-22 · a token that isn't a full uuid stays text", () => {
    expect(toParts("<@priya> and <@a0000000-0000>")).toEqual([
      { type: "text", text: "<@priya> and <@a0000000-0000>" },
    ]);
  });

  it("AC-22 · lowers the id of an upper-case token, as the database does", () => {
    expect(toParts(`<@${PRIYA.toUpperCase()}>`)).toEqual([{ type: "mention", userId: PRIYA }]);
  });

  it("returns no parts for an empty body", () => {
    expect(toParts("")).toEqual([]);
  });
});

describe("toBody", () => {
  it("AC-22 · writes mentions back as <@id> tokens and round-trips", () => {
    const body = `Hi <@${PRIYA}>, see <@${VIKRAM}>.`;
    expect(toBody(toParts(body))).toBe(body);
    expect(
      toBody([
        { type: "mention", userId: PRIYA },
        { type: "text", text: " ok" },
      ]),
    ).toBe(`<@${PRIYA}> ok`);
  });
});

describe("mentionIds", () => {
  it("AC-22 · the distinct ids of a body's tokens, sorted like private.mention_ids", () => {
    expect(mentionIds(`<@${VIKRAM}> <@${PRIYA}> <@${VIKRAM.toUpperCase()}>`)).toEqual([
      PRIYA,
      VIKRAM,
    ]);
    expect(mentionIds("no mentions")).toEqual([]);
  });
});
