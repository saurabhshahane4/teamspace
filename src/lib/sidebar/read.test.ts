import { describe, expect, it } from "vitest";
import { countMaps, toSidebarDms } from "./read";

// Slice 9 · the sidebar's direct message rows (docs/screens.md SCR-02; Q-S9-12, Q-S9-13).
const row = (over: Record<string, unknown> = {}) => ({
  id: "c0000000-0000-4000-8000-0000000000aa",
  kind: "dm" as const,
  unread_count: 2,
  mention_count: 1,
  last_activity: "2026-11-28T10:00:00Z",
  participants: [
    {
      id: "a0000000-0000-4000-8000-000000000004",
      displayName: "Vikram",
      avatarColor: 4,
      role: "member",
    },
  ],
  ...over,
});

describe("toSidebarDms", () => {
  it("AC-26 · carries the counts and names the row after the other people", () => {
    expect(toSidebarDms([row()])).toEqual([
      {
        id: "c0000000-0000-4000-8000-0000000000aa",
        kind: "dm",
        title: "Vikram",
        unreadCount: 2,
        mentionCount: 1,
        participants: [
          {
            id: "a0000000-0000-4000-8000-000000000004",
            displayName: "Vikram",
            avatarColor: 4,
            role: "member",
          },
        ],
      },
    ]);
  });

  it("AC-45 · never turns an ordinary channel into a conversation row", () => {
    expect(toSidebarDms([row({ kind: "channel" })])).toEqual([]);
  });

  it('AC-43 · a group whose others left reads "Just you"; malformed participants don\'t throw', () => {
    expect(toSidebarDms([row({ kind: "group_dm", participants: [] })])[0].title).toBe("Just you");
    expect(toSidebarDms([row({ participants: "oops" })])[0].title).toBe("Just you");
    expect(toSidebarDms(null)).toEqual([]);
  });
});

describe("countMaps", () => {
  it("AC-26 · merges channels and conversations for the unread and mention providers", () => {
    const dms = toSidebarDms([row()]);
    const maps = countMaps([{ id: "ch", unreadCount: 3, mentionCount: 0 }], dms);
    expect(maps.unread).toEqual({ ch: 3, "c0000000-0000-4000-8000-0000000000aa": 2 });
    expect(maps.mention).toEqual({ ch: 0, "c0000000-0000-4000-8000-0000000000aa": 1 });
  });
});
