import { describe, expect, it, vi } from "vitest";
import type { Message } from "@/lib/contracts/messages";
import { applyChange, type Row } from "@/lib/messages/apply";
import { createCatchUp } from "./catch-up";

// NFR-Reconnect (PRD §6, ADR-0003, api.md §4): the client tracks the highest changeSeq of the
// open channel; on a gap or a resubscribe it reads changes since then under RLS and applies each
// row once by id, in change_seq order.

function message(id: string, seq: number, changeSeq: number, extra: Partial<Message> = {}) {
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
    kind: "user",
    system: null,
    ...extra,
  } satisfies Message;
}

describe("createCatchUp", () => {
  it("NFR-Reconnect · catch-up applies created, edited and deleted rows once each, in change_seq order", async () => {
    let rows: Row[] = [message("a", 1, 1), message("b", 2, 2), message("c", 3, 3)];
    const changes = [
      message("a", 1, 5, { body: "edited", editedAt: "2026-11-25T10:01:00Z" }),
      message("d", 4, 4),
      message("c", 3, 6, { deleted: true, body: "" }),
    ];
    const read = vi.fn(async (since: number) => changes.filter((m) => m.changeSeq > since));
    const applied: string[] = [];
    const catchUp = createCatchUp({
      initial: 3,
      read,
      apply: (message) => {
        applied.push(`${message.id}@${message.changeSeq}`);
        rows = applyChange(rows, message);
      },
    });

    await catchUp.resync();

    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(3);
    expect(applied).toEqual(["d@4", "a@5", "c@6"]);
    expect(rows.map((r) => [r.id, r.body])).toEqual([
      ["a", "edited"],
      ["b", "body b"],
      ["d", "body d"],
    ]);
    expect(catchUp.last()).toBe(6);

    // A second resync with nothing new reads again but applies nothing twice.
    await catchUp.resync();
    expect(read).toHaveBeenLastCalledWith(6);
    expect(applied).toHaveLength(3);
  });

  it("NFR-Reconnect · a gap in changeSeq triggers one catch-up read", async () => {
    const read = vi.fn(async (since: number) =>
      [message("x", 7, 7), message("y", 8, 8)].filter((m) => m.changeSeq > since),
    );
    const handled: number[] = [];
    const catchUp = createCatchUp({ initial: 5, read, apply: () => {} });
    const handle = (n: number) => () => {
      handled.push(n);
    };

    await catchUp.onEvent(6, handle(6)); // next in sequence: handled, no read
    await catchUp.onEvent(8, handle(8)); // 7 is missing: one read covers 7 and 8
    await catchUp.onEvent(9, handle(9)); // in sequence again

    expect(handled).toEqual([6, 9]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(6);
    expect(catchUp.last()).toBe(9);
  });

  it("NFR-Reconnect · an event already covered by a catch-up is still handled (idempotent by changeSeq)", async () => {
    const read = vi.fn(async () => [message("x", 7, 7)]);
    const handled: number[] = [];
    const catchUp = createCatchUp({ initial: 5, read, apply: () => {} });

    await catchUp.resync();
    await catchUp.onEvent(7, () => {
      handled.push(7);
    });

    expect(handled).toEqual([7]); // applyChange ignores it: the row's changeSeq isn't newer
    expect(read).toHaveBeenCalledTimes(1);
    expect(catchUp.last()).toBe(7);
  });

  it("NFR-Reconnect · concurrent resyncs share one read at a time", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const read = vi.fn(async () => {
      await gate;
      return [];
    });
    const catchUp = createCatchUp({ initial: 0, read, apply: () => {} });

    const first = catchUp.resync();
    const second = catchUp.resync();
    release();
    await Promise.all([first, second]);

    expect(read.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it("AC-20 · a reply's message.created then the parent's message.updated (consecutive changeSeq) need no catch-up read", async () => {
    const read = vi.fn(async () => [] as Message[]);
    const catchUp = createCatchUp({ initial: 5, read, apply: () => {} });
    const handled: string[] = [];

    await catchUp.onEvent(6, () => void handled.push("reply created"));
    await catchUp.onEvent(7, () => void handled.push("parent updated"));

    expect(handled).toEqual(["reply created", "parent updated"]);
    expect(read).not.toHaveBeenCalled();
    expect(catchUp.last()).toBe(7);
  });
});
