import { describe, expect, it } from "vitest";
import { decideScheduled } from "./timers";

// AC-93 · a scheduled message is its author's alone (PRD §2.2).

const PRIYA = "a0000000-0000-4000-8000-000000000002";
const VIKRAM = "a0000000-0000-4000-8000-000000000004";
const WS = "b0000000-0000-4000-8000-000000000001";

describe("AC-93 · decideScheduled", () => {
  it("AC-93 c2 · the author may edit, send and delete", () => {
    for (const action of ["scheduled.edit", "scheduled.send", "scheduled.delete"] as const)
      expect(
        decideScheduled(action, PRIYA, {
          row: { authorId: PRIYA, workspaceId: WS },
          actorInWorkspace: true,
        }),
      ).toEqual({ allowed: true, workspaceId: WS });
  });
  it("AC-93 c2 · anyone else gets scheduled_not_found, audited in a workspace they're in", () => {
    expect(
      decideScheduled("scheduled.send", VIKRAM, {
        row: { authorId: PRIYA, workspaceId: WS },
        actorInWorkspace: true,
      }),
    ).toEqual({ allowed: false, code: "scheduled_not_found", workspaceId: WS });
  });
  it("AC-93 c2 · an outsider or an unknown id: no workspace to audit in", () => {
    expect(
      decideScheduled("scheduled.edit", VIKRAM, {
        row: { authorId: PRIYA, workspaceId: WS },
        actorInWorkspace: false,
      }),
    ).toEqual({ allowed: false, code: "scheduled_not_found", workspaceId: null });
    expect(
      decideScheduled("scheduled.delete", PRIYA, { row: null, actorInWorkspace: false }),
    ).toEqual({ allowed: false, code: "scheduled_not_found", workspaceId: null });
  });
});
