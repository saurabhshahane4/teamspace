import { reactionRoute } from "@/lib/reactions/write";

// docs/api.md §3.5 · PUT adds and DELETE removes the caller's reaction on a message (AC-46).
// Both answer 204 and are idempotent; `:emoji` is one emoji, URL-encoded (slice-8.md Q-S8-4).
export const PUT = reactionRoute("reaction.add");
export const DELETE = reactionRoute("reaction.remove");
