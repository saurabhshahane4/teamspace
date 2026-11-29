// AC-72 · every settings change saves on its own. The state of one control's save, and the words
// for an error: the control keeps its own state, shows it in a status line and puts the previous
// value back when the save fails. Pure; the hook that drives it is in use-autosave.ts.

export type SaveState =
  | { status: "idle" }
  | { status: "saving" }
  | { status: "saved" }
  | { status: "error"; message: string };

export type SaveAction =
  | { type: "start" }
  | { type: "saved"; stillPending?: boolean }
  | { type: "failed"; message: string; stillPending?: boolean }
  | { type: "reset" };

export function reduceSave(state: SaveState, action: SaveAction): SaveState {
  switch (action.type) {
    case "start":
      return { status: "saving" };
    case "saved":
      // A newer save is still running: its result decides what shows.
      return action.stillPending ? { status: "saving" } : { status: "saved" };
    case "failed":
      return action.stillPending
        ? { status: "saving" }
        : { status: "error", message: action.message };
    case "reset":
      return { status: "idle" };
  }
}

/** The inline message for an API error code; never the server's own wording (api.md §2). */
export function saveMessage(code: string | undefined): string {
  switch (code) {
    case "rate_limited":
      return "Too many attempts. Try again shortly.";
    case "forbidden_role":
    case "member_deactivated":
      return "Your role can't do this.";
    case "last_admin":
      return "A workspace needs at least one admin.";
    case "validation_failed":
      return "Check the value and try again.";
    case "unauthenticated":
      return "Sign in again to save this.";
    case "file_too_large":
      return "Use a picture up to 5 MB.";
    case "file_type_mismatch":
      return "Use a PNG, JPEG or WebP picture.";
    default:
      return "Couldn't save. Try again.";
  }
}
