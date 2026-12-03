import { describe, expect, it, vi } from "vitest";
import { activityHref } from "@/lib/activity/href";
import type { Row } from "@/lib/messages/apply";
import { REACTION_PALETTE } from "@/lib/contracts/reactions";
import {
  MESSAGE_MENU_ITEMS,
  QUICK_REACTIONS,
  menuItemsFor,
  sheetItems,
  type MessageActionContext,
  type MessageMenuItem,
} from "./message-menu-items";

// docs/plans/slice-16.md §3.4 · AC-80 the "More actions" menu is built from descriptors.

const row = { id: "m1", channelId: "c1", parentId: null } as Row;

function context(overrides: Partial<MessageActionContext> = {}): MessageActionContext {
  return {
    row,
    own: false,
    canReply: true,
    canPin: false,
    pinned: false,
    canSave: true,
    saved: false,
    settled: true,
    narrow: false,
    openThread: vi.fn(),
    togglePin: vi.fn(),
    toggleSave: vi.fn(),
    copyLink: vi.fn(),
    startEdit: vi.fn(),
    askDelete: vi.fn(),
    canFollow: false,
    following: false,
    toggleFollow: vi.fn(),
    canMarkUnread: false,
    markUnread: vi.fn(),
    canRemind: false,
    remindMe: vi.fn(),
    ...overrides,
  };
}

const labels = (c: MessageActionContext) => menuItemsFor(c).map((item) => item.label(c));

describe("AC-80 · More actions", () => {
  it("AC-80 c1 · a reader who can't post sees only Copy link", () => {
    expect(labels(context())).toEqual(["Copy link"]);
  });

  it("AC-80 c1 · a member sees Pin or Unpin and Copy link; the author also Edit and Delete", () => {
    expect(labels(context({ canPin: true }))).toEqual(["Pin message", "Copy link"]);
    expect(labels(context({ canPin: true, pinned: true, own: true }))).toEqual([
      "Unpin message",
      "Copy link",
      "Edit message",
      "Delete message",
    ]);
  });

  it("AC-80 c1 · a message still sending or failed has nothing to link to", () => {
    expect(labels(context({ settled: false, canSave: false, canReply: false }))).toEqual([]);
  });

  it("AC-80 c2 · at narrow widths Reply in thread and Save move into the menu", () => {
    expect(labels(context({ narrow: true, saved: true }))).toEqual([
      "Reply in thread",
      "Remove from saved",
      "Copy link",
    ]);
    // Inside a thread there's no Reply in thread.
    expect(labels(context({ narrow: true, canReply: false }))).toEqual([
      "Save message",
      "Copy link",
    ]);
  });

  it("AC-80 c3 · each item runs its own action", () => {
    const c = context({ own: true, canPin: true });
    for (const item of menuItemsFor(c)) item.run(c);
    expect(c.togglePin).toHaveBeenCalledOnce();
    expect(c.copyLink).toHaveBeenCalledOnce();
    expect(c.startEdit).toHaveBeenCalledOnce();
    expect(c.askDelete).toHaveBeenCalledOnce();
    expect(c.openThread).not.toHaveBeenCalled();
  });

  it("AC-80 c4 · a later slice adds an item with one entry (extension point E-1)", () => {
    const remind: MessageMenuItem = {
      id: "remind",
      label: () => "Remind me about this",
      icon: MESSAGE_MENU_ITEMS[0].icon,
      show: (c) => c.settled,
      run: () => {},
    };
    const items = [...MESSAGE_MENU_ITEMS, remind];
    expect(menuItemsFor(context(), items).map((item) => item.id)).toEqual(["copy-link", "remind"]);
    expect(new Set(MESSAGE_MENU_ITEMS.map((item) => item.id)).size).toBe(MESSAGE_MENU_ITEMS.length);
  });

  it("AC-80 c5 · Copy link uses the AC-49 open-at-message route; a reply opens its thread", () => {
    expect(activityHref("w1", { channelId: "c1", id: "m1", parentId: null })).toBe(
      "/w/w1/c/c1?at=m1",
    );
    expect(activityHref("w1", { channelId: "c1", id: "r1", parentId: "m1" })).toBe(
      "/w/w1/c/c1?at=m1&thread=m1&reply=r1",
    );
  });
});

describe("Slice 18 · More menu items (AC-88, AC-90)", () => {
  it("AC-88 c3 · AC-90 c3 · Mark unread and Follow thread show when allowed, before Pin", () => {
    expect(labels(context({ canPin: true, canMarkUnread: true, canFollow: true }))).toEqual([
      "Mark unread",
      "Follow thread",
      "Pin message",
      "Copy link",
    ]);
    expect(labels(context({ canFollow: true, following: true }))).toEqual([
      "Unfollow thread",
      "Copy link",
    ]);
  });

  it("AC-88 c1 · AC-90 c3 · each runs its own action", () => {
    const markUnread = vi.fn();
    const toggleFollow = vi.fn();
    const c = context({ canMarkUnread: true, canFollow: true, markUnread, toggleFollow });
    for (const item of menuItemsFor(c)) if (item.id !== "copy-link") item.run(c);
    expect(markUnread).toHaveBeenCalledOnce();
    expect(toggleFollow).toHaveBeenCalledOnce();
  });
});

describe("Slice 19 · Remind me in the More menu (AC-94)", () => {
  it("AC-94 c8 · shows for a message the viewer can read, after Follow thread and before Pin", () => {
    expect(labels(context({ canFollow: true, canRemind: true, canPin: true }))).toEqual([
      "Follow thread",
      "Remind me about this",
      "Pin message",
      "Copy link",
    ]);
    expect(labels(context({ canRemind: false }))).toEqual(["Copy link"]);
  });

  it("AC-94 c8 · choosing it opens the reminder dialog", () => {
    const remindMe = vi.fn();
    const c = context({ canRemind: true, remindMe });
    menuItemsFor(c)
      .find((item) => item.id === "remind-me")!
      .run(c);
    expect(remindMe).toHaveBeenCalledOnce();
  });
});

describe("Slice 21 · the action sheet on touch (AC-105)", () => {
  const sheet = (c: MessageActionContext) => sheetItems(c).map((item) => item.label(c));

  it("AC-105 c6 · the sheet lists every allowed action from the same list as the menu, Reply and Save first", () => {
    const all = context({
      own: true,
      canPin: true,
      canFollow: true,
      canMarkUnread: true,
      canRemind: true,
    });
    expect(sheet(all)).toEqual([
      "Reply in thread",
      "Save message",
      "Mark unread",
      "Follow thread",
      "Remind me about this",
      "Pin message",
      "Copy link",
      "Edit message",
      "Delete message",
    ]);
    // No second list: every sheet item is one of MESSAGE_MENU_ITEMS, in its order.
    const ids = sheetItems(all).map((item) => item.id);
    expect(ids).toEqual(MESSAGE_MENU_ITEMS.map((item) => item.id));
  });

  it("AC-105 c7 · only actions the person may take (AC-80): a reader of someone else's message", () => {
    expect(sheet(context({ canReply: false }))).toEqual(["Save message", "Copy link"]);
    expect(sheet(context({ settled: false, canSave: false, canReply: false }))).toEqual([]);
  });

  it("AC-105 c8 · six quick reactions, the start of the reaction palette", () => {
    expect(QUICK_REACTIONS).toEqual(REACTION_PALETTE.slice(0, 6));
  });
});
