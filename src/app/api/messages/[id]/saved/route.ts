import { markRoute } from "@/lib/marks/write";

// docs/api.md §3.5 · PUT saves and DELETE removes a message from the caller's private Saved list
// (AC-61). Both answer 204 and are idempotent.
export const PUT = markRoute("saved", true);
export const DELETE = markRoute("saved", false);
