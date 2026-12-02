import { followRoute } from "@/lib/catch-up/routes";

// docs/api.md §3.5c · PUT follows and DELETE unfollows a thread (AC-90). Both answer 204 and are
// idempotent. Anyone who can read the thread may follow it.
export const PUT = followRoute(true);
export const DELETE = followRoute(false);
