import { z } from "zod";

// Direct message contracts (docs/api.md §3.3a, §6; docs/plans/slice-9.md; ADR-0017). A direct
// message is a channel with a kind; the shapes shared with channels are in `channels.ts`.

/** A conversation has at most this many people, the caller included (AC-43, R2-6). */
export const MAX_DM_PEOPLE = 8;

/** The other people in `POST /dms` and `POST /participants`: 1 to 7, each once. */
const OtherPeople = z
  .array(z.uuid())
  .min(1)
  .max(MAX_DM_PEOPLE - 1)
  .refine((ids) => new Set(ids).size === ids.length, "Choose each person once.");

/** POST /api/workspaces/:wsId/dms (AC-42, AC-43). One person is a one-to-one, 2 to 7 a group. */
export const StartDmBody = z.strictObject({ userIds: OtherPeople });
export type StartDmBody = z.infer<typeof StartDmBody>;

/** POST /api/channels/:id/participants (AC-43): people added to a group. */
export const AddParticipantsBody = z.strictObject({ userIds: OtherPeople });
export type AddParticipantsBody = z.infer<typeof AddParticipantsBody>;

/** Sent to channel:{id} when someone joins or leaves a direct message (AC-43). Ids only. */
export const ParticipantsChanged = z.strictObject({
  type: z.literal("participants.changed"),
  channelId: z.uuid(),
  v: z.literal(1),
});
export type ParticipantsChanged = z.infer<typeof ParticipantsChanged>;

/** A `participants.changed` broadcast, or null. Contract keys only, as `parseReactionChanged`. */
export function parseParticipantsChanged(payload: unknown): ParticipantsChanged | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { type, channelId, v } = payload as Record<string, unknown>;
  const parsed = ParticipantsChanged.safeParse({ type, channelId, v });
  return parsed.success ? parsed.data : null;
}
