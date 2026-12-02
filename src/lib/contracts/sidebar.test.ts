import { describe, expect, it } from "vitest";
import {
  CollapseBody,
  CreateSectionBody,
  MoveBody,
  parseSidebarChanged,
  RenameSectionBody,
} from "./sidebar";

// docs/api.md §3.5c, §6 · Slice 17 contracts (AC-83 to AC-85).

const ID = "00000000-0000-4000-8000-000000000001";
const WS = "b0000000-0000-4000-8000-000000000001";

describe("section names", () => {
  it("AC-85 c2 · are trimmed and 1 to 40 characters", () => {
    expect(CreateSectionBody.parse({ name: "  Projects " })).toEqual({ name: "Projects" });
    expect(CreateSectionBody.safeParse({ name: "   " }).success).toBe(false);
    expect(CreateSectionBody.safeParse({ name: "a".repeat(40) }).success).toBe(true);
    expect(CreateSectionBody.safeParse({ name: "a".repeat(41) }).success).toBe(false);
  });

  it("AC-85 c2 · refuse control characters and unknown fields", () => {
    expect(RenameSectionBody.safeParse({ name: "Tab\there" }).success).toBe(false);
    expect(CreateSectionBody.safeParse({ name: "Ok", workspaceId: WS }).success).toBe(false);
  });
});

describe("move and collapse bodies", () => {
  it("AC-85 c5 · Move to takes a section id or null", () => {
    expect(MoveBody.parse({ sectionId: ID })).toEqual({ sectionId: ID });
    expect(MoveBody.parse({ sectionId: null })).toEqual({ sectionId: null });
    expect(MoveBody.safeParse({ sectionId: "projects" }).success).toBe(false);
    expect(MoveBody.safeParse({}).success).toBe(false);
  });

  it("AC-83 c2 · collapse takes starred, channels, dms or a section id", () => {
    for (const section of ["starred", "channels", "dms", ID])
      expect(CollapseBody.safeParse({ section, collapsed: true }).success).toBe(true);
    expect(CollapseBody.safeParse({ section: "threads", collapsed: true }).success).toBe(false);
    expect(CollapseBody.safeParse({ section: "dms" }).success).toBe(false);
  });
});

describe("sidebar.changed", () => {
  it("AC-83 c4 · carries the workspace id only (Realtime's own id is dropped)", () => {
    expect(
      parseSidebarChanged({ type: "sidebar.changed", workspaceId: WS, v: 1, id: "x" }),
    ).toEqual({ type: "sidebar.changed", workspaceId: WS, v: 1 });
  });

  it("AC-83 c4 · anything else is refused", () => {
    expect(
      parseSidebarChanged({ type: "sidebar.changed", workspaceId: WS, v: 1, name: "x" }),
    ).toBeNull();
    expect(parseSidebarChanged({ type: "mute.changed", workspaceId: WS, v: 1 })).toBeNull();
    expect(parseSidebarChanged(null)).toBeNull();
  });
});
