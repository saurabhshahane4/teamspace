import { z } from "zod";

// Slice 11 contracts (docs/api.md §3.5a, §3.7, §6; docs/plans/slice-11.md): activity, mute and
// do-not-disturb. Events carry ids and flags only (security rule 3); clients re-read under RLS.

/** `POST /api/activity/read`: the activity items that were opened (AC-51), at most 100. */
export const ActivityRead = z.strictObject({
  messageIds: z.array(z.uuid()).min(1).max(100),
});

/** A do-not-disturb end more than this many hours away is refused (Q-S11-13). */
export const MAX_DND_HOURS = 72;

/** `PUT /api/me/dnd`: an end time, or null for "until turned off" (AC-54). */
export const DndBody = z.strictObject({
  until: z.iso.datetime({ offset: true }).nullable(),
});
export type DndBody = z.infer<typeof DndBody>;

/**
 * Why an end time can't be used, or null when it can: null always can; otherwise it must be in the
 * future and at most 72 hours away (`set_dnd` checks the same again in the database).
 */
export function checkDndUntil(until: string | null, now: number): string | null {
  if (until === null) return null;
  const at = Date.parse(until);
  if (!Number.isFinite(at) || at <= now) return "Choose a time in the future.";
  if (at > now + MAX_DND_HOURS * 3_600_000)
    return `Do not disturb can last at most ${MAX_DND_HOURS} hours.`;
  return null;
}

/** Sent to user:{id} for a reply in a thread the person started or replied in (AC-51). */
export const ActivityCreated = z.strictObject({
  type: z.literal("activity.created"),
  messageId: z.uuid(),
  channelId: z.uuid(),
  v: z.literal(1),
});
export type ActivityCreated = z.infer<typeof ActivityCreated>;

/** Sent to user:{id} when an activity item is opened, in any tab or device (AC-51). */
export const ActivityReadEvent = z.strictObject({
  type: z.literal("activity.read"),
  messageId: z.uuid(),
  v: z.literal(1),
});
export type ActivityReadEvent = z.infer<typeof ActivityReadEvent>;

/** Sent to user:{id} when the person mutes or unmutes a channel or conversation (AC-53). */
export const MuteChanged = z.strictObject({
  type: z.literal("mute.changed"),
  channelId: z.uuid(),
  muted: z.boolean(),
  v: z.literal(1),
});
export type MuteChanged = z.infer<typeof MuteChanged>;

/** Sent to workspace:{id} when someone's do-not-disturb changes (AC-54). The user id only. */
export const DndChanged = z.strictObject({
  type: z.literal("dnd.changed"),
  userId: z.uuid(),
  v: z.literal(1),
});
export type DndChanged = z.infer<typeof DndChanged>;

function keys<T>(payload: unknown, names: readonly string[], schema: z.ZodType<T>): T | null {
  if (typeof payload !== "object" || payload === null) return null;
  const record = payload as Record<string, unknown>;
  const picked = Object.fromEntries(names.map((name) => [name, record[name]]));
  const parsed = schema.safeParse(picked);
  return parsed.success ? parsed.data : null;
}

// Broadcasts sent from the database carry delivery fields of Realtime's own (an `id`), so only the
// contract's keys are checked and passed on (as `parseMentionCreated`).
export const parseActivityCreated = (payload: unknown) =>
  keys(payload, ["type", "messageId", "channelId", "v"], ActivityCreated);
export const parseActivityRead = (payload: unknown) =>
  keys(payload, ["type", "messageId", "v"], ActivityReadEvent);
export const parseMuteChanged = (payload: unknown) =>
  keys(payload, ["type", "channelId", "muted", "v"], MuteChanged);
export const parseDndChanged = (payload: unknown) =>
  keys(payload, ["type", "userId", "v"], DndChanged);
