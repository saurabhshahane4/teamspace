import { describe, expect, it } from "vitest";
import type { Message } from "@/lib/contracts/messages";
import { applyChange, applyDelete, prependOlder } from "./apply";

// docs/plans/slice-2.md PR 4 task 4.4 · live message.updated / message.deleted are applied by id
// and changeSeq, so an older event never overwrites a newer row (AC-16, AC-18).

function message(id: string, seq: number, changeSeq = seq, extra: Partial<Message> = {}): Message {
  return {
    id,
    channelId: "c",
    parentId: null,
    author: { id: "priya", displayName: "Priya", avatarColor: 2, role: "member" },
    body: `body ${id}`,
    seq,
    changeSeq,
    createdAt: "2026-11-25T10:00:00Z",
    editedAt: null,
    deleted: false,
    replyCount: 0,
    lastReplyAt: null,
    mentions: [],
    attachments: [],
    ...extra,
    kind: extra.kind ?? "user",
    system: extra.system ?? null,
  };
}

const ids = (rows: Message[]) => rows.map((row) => row.id);

describe("applyChange", () => {
  const rows = [message("a", 1), message("b", 2), message("c", 3)];

  it("AC-18 · replaces an edited row in place when its changeSeq is newer", () => {
    const edited = message("b", 2, 7, { body: "fixed", editedAt: "2026-11-25T10:05:00Z" });

    const next = applyChange(rows, edited);

    expect(ids(next)).toEqual(["a", "b", "c"]);
    expect(next[1]).toEqual(edited);
  });

  it("AC-16 · ignores an event whose changeSeq is not newer than the row's", () => {
    const current = [message("a", 1), message("b", 2, 7, { body: "newest" })];

    expect(applyChange(current, message("b", 2, 5, { body: "stale" }))).toBe(current);
    expect(applyChange(current, message("b", 2, 7, { body: "same" }))).toBe(current);
  });

  it("AC-16 · adds a new message in seq order", () => {
    expect(ids(applyChange([message("a", 1), message("c", 3)], message("b", 2)))).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("AC-19 · never inserts a row older than the loaded window", () => {
    const window = [message("x", 50), message("y", 51)];

    expect(applyChange(window, message("old", 10, 60))).toBe(window);
  });

  it("AC-18 · removes a row that arrives deleted", () => {
    expect(ids(applyChange(rows, message("b", 2, 8, { deleted: true, body: "" })))).toEqual([
      "a",
      "c",
    ]);
  });

  it("AC-31 · replaces the optimistic row that has the same clientMsgId", () => {
    const pending = { ...message("pending:1", Number.MAX_SAFE_INTEGER, 0), clientMsgId: "k1" };
    const confirmed = { ...message("m1", 4), clientMsgId: "k1" };

    expect(applyChange([...rows, pending], confirmed)).toEqual([...rows, confirmed]);
  });
});

describe("applyDelete", () => {
  it("AC-18 · removes the row with that id", () => {
    const rows = [message("a", 1), message("b", 2)];

    expect(ids(applyDelete(rows, { messageId: "b", changeSeq: 9 }))).toEqual(["a"]);
  });

  it("AC-16 · ignores a delete older than the row's changeSeq, or for an unknown id", () => {
    const rows = [message("a", 1), message("b", 2, 9)];

    expect(applyDelete(rows, { messageId: "b", changeSeq: 4 })).toBe(rows);
    expect(applyDelete(rows, { messageId: "zz", changeSeq: 20 })).toBe(rows);
  });
});

describe("prependOlder", () => {
  it("AC-19 · puts an older page before the loaded rows, oldest first, without duplicates", () => {
    const loaded = [message("c", 51), message("d", 52)];
    const older = [message("a", 1), message("b", 2), message("c", 51)];

    expect(ids(prependOlder(loaded, older))).toEqual(["a", "b", "c", "d"]);
  });
});

// docs/plans/slice-5.md PR 4 task 4.5 · a deleted message with replies stays as a placeholder.
describe("applyChange · deleted parents (AC-36)", () => {
  const rows = [message("a", 1), message("b", 2, 2, { replyCount: 1 }), message("c", 3)];

  it("AC-36 · a deleted message with replies stays in place as a placeholder", () => {
    const deleted = message("b", 2, 9, { deleted: true, body: "", replyCount: 1 });

    const next = applyChange(rows, deleted);

    expect(ids(next)).toEqual(["a", "b", "c"]);
    expect(next[1]).toMatchObject({ deleted: true, replyCount: 1 });
  });

  it("AC-36 · a deleted message without replies is removed", () => {
    const next = applyChange(rows, message("c", 3, 9, { deleted: true, body: "" }));

    expect(ids(next)).toEqual(["a", "b"]);
  });

  it("AC-36 · a deleted parent whose replies are all gone is removed (Q-S5-5)", () => {
    const next = applyChange(rows, message("b", 2, 10, { deleted: true, body: "", replyCount: 0 }));

    expect(ids(next)).toEqual(["a", "c"]);
  });
});
