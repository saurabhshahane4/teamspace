import { describe, expect, it } from "vitest";
import type { ChannelView } from "@/lib/contracts/channels";
import { accessOf, declinedDetail } from "./access";

// SCR-04 states chosen from ChannelView (docs/plans/slice-1.md task 4.1, ADR-0004 A12).
const base = {
  id: "c0000000-0000-4000-8000-000000000002",
  name: "finance",
  kind: "channel",
} as const;

describe("accessOf", () => {
  it("AC-14 c1 · a non-member of a private channel gets the disabled-with-reason state", () => {
    const view: ChannelView = {
      ...base,
      visibility: "private",
      membership: "none",
      canJoin: false,
    };
    expect(accessOf(view)).toEqual({
      kind: "not-member",
      reason: "You're not a member of #finance",
    });
  });

  it('AC-14 c6 · an admin not in a private channel gets "Join channel", logged', () => {
    const view: ChannelView = { ...base, visibility: "private", membership: "none", canJoin: true };
    expect(accessOf(view)).toEqual({
      kind: "can-join",
      reason: "You're not a member of #finance",
      detail: "Joining is logged.",
    });
  });

  it("AC-14 c5 · a member gets the composer", () => {
    const view: ChannelView = { ...base, visibility: "private", membership: "member" };
    expect(accessOf(view)).toEqual({ kind: "member" });
  });

  it("a missing canJoin means the caller can't join", () => {
    const view: ChannelView = { ...base, visibility: "private", membership: "none" };
    expect(accessOf(view).kind).toBe("not-member");
  });

  it('AC-32 · a workspace member outside a private channel gets "Request to join"', () => {
    const view: ChannelView = {
      ...base,
      visibility: "private",
      membership: "none",
      canJoin: false,
      joinRequest: null,
    };
    expect(accessOf(view)).toEqual({
      kind: "can-request",
      reason: "You're not a member of #finance",
    });
  });

  it('AC-32 · a pending request gets "Request pending"', () => {
    const view: ChannelView = {
      ...base,
      visibility: "private",
      membership: "none",
      canJoin: false,
      joinRequest: { status: "pending" },
    };
    expect(accessOf(view)).toEqual({
      kind: "request-pending",
      reason: "You're not a member of #finance",
      detail: "A channel member needs to approve your request.",
    });
  });

  it("AC-33 · a declined request gets the declined state with the time they may ask again", () => {
    const view: ChannelView = {
      ...base,
      visibility: "private",
      membership: "none",
      canJoin: false,
      joinRequest: { status: "declined", retryAfter: 3600 },
    };
    expect(accessOf(view, Date.UTC(2026, 10, 28, 12))).toEqual({
      kind: "request-declined",
      reason: "You're not a member of #finance",
      retryAt: Date.UTC(2026, 10, 28, 13),
    });
  });

  it("AC-14 c6 · an admin keeps Join channel even with a request on record (ADR-0010)", () => {
    const view: ChannelView = {
      ...base,
      visibility: "private",
      membership: "none",
      canJoin: true,
      joinRequest: { status: "pending" },
    };
    expect(accessOf(view).kind).toBe("can-join");
  });
});

describe("declinedDetail", () => {
  it("AC-33 · says the request wasn't approved and the date they can ask again", () => {
    expect(declinedDetail(Date.UTC(2026, 11, 5, 12), "en-GB", "UTC")).toBe(
      "Your request wasn't approved. You can ask again on 5 December 2026.",
    );
  });
});
