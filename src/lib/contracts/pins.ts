import { z } from "zod";

// Slice 13 contracts (docs/api.md §3.5, §6; docs/plans/slice-13.md Q-S13-11, Q-S13-13): the limits
// and events of pinned and saved messages. Events carry ids only (security rule 3).

/** At most this many pins per channel or conversation (`pin_message`, 409 `limit_reached`). */
export const PIN_LIMIT = 100;
/** At most this many saved messages per person (`save_message`, 409 `limit_reached`). */
export const SAVED_LIMIT = 500;

/** Sent to channel:{id} when a message is pinned or unpinned, or its pin goes with it (AC-60). */
export const PinChanged = z.strictObject({
  type: z.literal("pin.changed"),
  messageId: z.uuid(),
  v: z.literal(1),
});
export type PinChanged = z.infer<typeof PinChanged>;

/** A `pin.changed` broadcast, or null. Contract keys only, as `parseMentionCreated`. */
export function parsePinChanged(payload: unknown): PinChanged | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { type, messageId, v } = payload as Record<string, unknown>;
  const parsed = PinChanged.safeParse({ type, messageId, v });
  return parsed.success ? parsed.data : null;
}

/** Sent to user:{id} when the person saves or unsaves a message, in any tab (AC-61). */
export const SavedChanged = z.strictObject({
  type: z.literal("saved.changed"),
  messageId: z.uuid(),
  v: z.literal(1),
});
export type SavedChanged = z.infer<typeof SavedChanged>;

/** A `saved.changed` broadcast, or null. Contract keys only. */
export function parseSavedChanged(payload: unknown): SavedChanged | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { type, messageId, v } = payload as Record<string, unknown>;
  const parsed = SavedChanged.safeParse({ type, messageId, v });
  return parsed.success ? parsed.data : null;
}
