import { describe, expect, it } from "vitest";
import { reduceSave, saveMessage, type SaveState } from "./autosave";

// AC-72 · every settings change saves on its own: saving, then saved, or an inline error (and the
// control puts the previous value back). The state machine is pure; the hook around it is UI.

describe("reduceSave", () => {
  const idle: SaveState = { status: "idle" };

  it("AC-72 c1 · goes idle, saving, saved, and back to idle", () => {
    const saving = reduceSave(idle, { type: "start" });
    expect(saving).toEqual({ status: "saving" });
    const saved = reduceSave(saving, { type: "saved" });
    expect(saved).toEqual({ status: "saved" });
    expect(reduceSave(saved, { type: "reset" })).toEqual(idle);
  });

  it("AC-72 c2 · a failure shows an error that the next start clears", () => {
    const failed = reduceSave({ status: "saving" }, { type: "failed", message: "Couldn't save." });
    expect(failed).toEqual({ status: "error", message: "Couldn't save." });
    expect(reduceSave(failed, { type: "start" })).toEqual({ status: "saving" });
  });

  it("AC-72 c3 · a late 'saved' from an older request doesn't hide a newer one that is still saving", () => {
    expect(reduceSave({ status: "saving" }, { type: "saved", stillPending: true })).toEqual({
      status: "saving",
    });
    expect(
      reduceSave({ status: "saving" }, { type: "failed", message: "x", stillPending: true }),
    ).toEqual({ status: "saving" });
  });
});

describe("saveMessage", () => {
  it("AC-72 c2 · maps an error code to a short inline message and never shows the server's wording", () => {
    expect(saveMessage("rate_limited")).toMatch(/too many/i);
    expect(saveMessage("forbidden_role")).toMatch(/can't/i);
    expect(saveMessage("last_admin")).toBe("A workspace needs at least one admin.");
    expect(saveMessage("validation_failed")).toMatch(/check/i);
    expect(saveMessage("unauthenticated")).toMatch(/sign in/i);
    expect(saveMessage(undefined)).toMatch(/couldn't save/i);
    expect(saveMessage("something_new")).toMatch(/couldn't save/i);
  });
});
