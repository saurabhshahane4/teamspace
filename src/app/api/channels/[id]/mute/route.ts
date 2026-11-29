import { muteRoute } from "@/lib/channels/mute";

// docs/api.md §3.5a · PUT mutes and DELETE unmutes the caller's view of a channel or conversation
// (AC-53). Both answer 204 and are idempotent.
export const PUT = muteRoute(true);
export const DELETE = muteRoute(false);
