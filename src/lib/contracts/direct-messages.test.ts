import { describe, expect, it } from "vitest";
import { ChannelView } from "./channels";
import {
  AddParticipantsBody,
  MAX_DM_PEOPLE,
  parseDmMessageCreated,
  parseParticipantsChanged,
  StartDmBody,
} from "./direct-messages";

// Slice 9 · direct message contracts (docs/api.md §3.3a, §6; docs/plans/slice-9.md Q-S9-5, Q-S9-14).

const realtimeId = "fb15002d-7697-4ccd-8c4c-4bbd345e4f96";
const channelId = "c0000000-0000-4000-8000-000000000009";
const people = Array.from({ length: 8 }, (_, n) => `a0000000-0000-4000-8000-00000000000${n + 1}`);

describe("AC-43 · StartDmBody and AddParticipantsBody", () => {
  it("AC-42 · accepts one person", () => {
    expect(StartDmBody.safeParse({ userIds: [people[0]] }).success).toBe(true);
  });

  it("AC-43 · accepts up to 7 people (8 with the caller) and no more", () => {
    expect(MAX_DM_PEOPLE).toBe(8);
    expect(StartDmBody.safeParse({ userIds: people.slice(0, 7) }).success).toBe(true);
    expect(StartDmBody.safeParse({ userIds: people.slice(0, 8) }).success).toBe(false);
    expect(AddParticipantsBody.safeParse({ userIds: people.slice(0, 7) }).success).toBe(true);
    expect(AddParticipantsBody.safeParse({ userIds: people.slice(0, 8) }).success).toBe(false);
  });

  it("AC-42 · refuses nobody, duplicates, non-uuids and unknown fields", () => {
    expect(StartDmBody.safeParse({ userIds: [] }).success).toBe(false);
    expect(StartDmBody.safeParse({ userIds: [people[0], people[0]] }).success).toBe(false);
    expect(StartDmBody.safeParse({ userIds: ["priya"] }).success).toBe(false);
    expect(StartDmBody.safeParse({}).success).toBe(false);
    expect(StartDmBody.safeParse({ userIds: [people[0]], name: "x" }).success).toBe(false);
    expect(AddParticipantsBody.safeParse({ userIds: [] }).success).toBe(false);
  });
});

describe("AC-43 · participants.changed", () => {
  it("parses Realtime's payload, which adds its own id to the contract's keys", () => {
    expect(
      parseParticipantsChanged({ type: "participants.changed", channelId, v: 1, id: realtimeId }),
    ).toEqual({ type: "participants.changed", channelId, v: 1 });
  });

  it("AC-43 · carries ids only: a payload with content is rejected", () => {
    expect(parseParticipantsChanged({ type: "participants.changed", channelId, v: 2 })).toBeNull();
    expect(parseParticipantsChanged({ type: "message.created", channelId, v: 1 })).toBeNull();
    expect(parseParticipantsChanged({ type: "participants.changed", v: 1 })).toBeNull();
    expect(parseParticipantsChanged(null)).toBeNull();
    expect(parseParticipantsChanged("participants.changed")).toBeNull();
  });
});

describe("AC-26 · dm.message.created", () => {
  const messageId = "c0000000-0000-4000-8000-00000000000a";
  const authorId = "a0000000-0000-4000-8000-000000000002";
  const payload = {
    type: "dm.message.created",
    channelId,
    messageId,
    parentId: null,
    authorId,
    seq: 3,
    changeSeq: 3,
    v: 1,
  };

  it("parses Realtime's payload, which adds its own id to the contract's keys", () => {
    expect(parseDmMessageCreated({ ...payload, id: realtimeId })).toEqual(payload);
  });

  it("AC-26 · carries ids and numbers only: a body or any other key is dropped, a bad shape rejected", () => {
    expect(parseDmMessageCreated({ ...payload, body: "secret words" })).toEqual(payload);
    expect(parseDmMessageCreated({ ...payload, v: 2 })).toBeNull();
    expect(parseDmMessageCreated({ ...payload, channelId: "nope" })).toBeNull();
    expect(parseDmMessageCreated({ ...payload, type: "message.created" })).toBeNull();
    expect(parseDmMessageCreated(null)).toBeNull();
  });

  it("AC-26 · fits the unread logic's message.created shape once its type is set", () => {
    const parsed = parseDmMessageCreated(payload)!;
    expect({ ...parsed, type: "message.created" as const }).toMatchObject({
      channelId,
      parentId: null,
      authorId,
      seq: 3,
    });
  });
});

describe("AC-45 · ChannelView of a direct message", () => {
  const base = {
    id: channelId,
    name: "Priya, Vikram",
    visibility: "private",
    membership: "member",
  };

  it("AC-45 · carries the kind and the participants for a DM", () => {
    const view = ChannelView.parse({
      ...base,
      kind: "group_dm",
      participants: [{ id: people[0], displayName: "Priya", avatarColor: 2, role: "guest" }],
    });
    expect(view.kind).toBe("group_dm");
    expect(view.participants?.[0]).toMatchObject({ displayName: "Priya", role: "guest" });
  });

  it("AC-45 · a view without a kind is a channel (the previous release's shape)", () => {
    expect(ChannelView.parse(base).kind).toBe("channel");
  });

  it("AC-45 · refuses an unknown kind", () => {
    expect(ChannelView.safeParse({ ...base, kind: "broadcast" }).success).toBe(false);
  });
});
