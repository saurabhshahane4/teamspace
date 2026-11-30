import { markRoute } from "@/lib/marks/write";

// docs/api.md §3.5 · PUT pins and DELETE unpins a message of a conversation the caller can post in
// (AC-60). Both answer 204 and are idempotent.
export const PUT = markRoute("pin", true);
export const DELETE = markRoute("pin", false);
