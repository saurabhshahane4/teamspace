import { z } from "zod";
import { Emoji } from "./reactions";

// Slice 13 contracts (docs/api.md §3.7, §6; docs/plans/slice-13.md Q-S13-1 to Q-S13-8): the profile
// fields, the status and its event. Text is plain text everywhere it is shown (security rule 7).

export const MAX_TITLE = 80;
export const MAX_STATUS_TEXT = 100;
/** A status can clear at most this many hours from now: "this week" is under 8 days (Q-S13-2). */
export const MAX_STATUS_HOURS = 192;

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const noControl = (value: string) => !CONTROL.test(value);

/**
 * An IANA time zone name the browser knows ("Asia/Kolkata", "UTC"). The database checks the name
 * against `pg_timezone_names` as well, so a name only one of them knows is refused. Offsets such
 * as "+05:30", spaces and path tricks are never names.
 */
export function isKnownTimeZone(zone: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/.test(zone) || zone.length > 64)
    return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const Title = z
  .string()
  .trim()
  .max(MAX_TITLE, `A title can be up to ${MAX_TITLE} characters.`)
  .refine(noControl, "A title is plain text.")
  .transform((value) => (value === "" ? null : value));

const TimeZone = z.string().refine(isKnownTimeZone, "That isn't a time zone we know.");

export const MAX_DISPLAY_NAME = 80;
const DisplayName = z
  .string()
  .trim()
  .min(1, "Enter a name.")
  .max(MAX_DISPLAY_NAME, `A name can be up to ${MAX_DISPLAY_NAME} characters.`)
  .refine(noControl, "A name is plain text.");

/**
 * `PATCH /api/me/profile` (AC-59, AC-66): a display name, a title and/or a time zone; null (or an
 * empty title) clears a title or zone, a name can't be cleared. A missing key is left as it is, and
 * at least one must be there.
 */
export const UpdateProfileBody = z
  .strictObject({
    displayName: DisplayName.optional(),
    title: Title.nullable().optional(),
    timeZone: TimeZone.nullable().optional(),
  })
  .refine(
    (value) =>
      value.displayName !== undefined || value.title !== undefined || value.timeZone !== undefined,
    { message: "Send a name, a title or a time zone." },
  );
export type UpdateProfileBody = z.infer<typeof UpdateProfileBody>;

/** `PUT /api/me/status` (AC-58): one emoji, up to 100 characters, and when it clears (or null). */
export const StatusBody = z.strictObject({
  emoji: Emoji,
  text: z
    .string()
    .trim()
    .max(MAX_STATUS_TEXT, `A status can be up to ${MAX_STATUS_TEXT} characters.`)
    .refine(noControl, "A status is plain text."),
  clearAt: z.iso.datetime({ offset: true }).nullable(),
});
export type StatusBody = z.infer<typeof StatusBody>;

/**
 * Why a clear time can't be used, or null when it can: null always can; otherwise it must be in the
 * future and under 8 days away (`set_status` checks the same again in the database).
 */
export function checkStatusClearAt(clearAt: string | null, now: number): string | null {
  if (clearAt === null) return null;
  const at = Date.parse(clearAt);
  if (!Number.isFinite(at) || at <= now) return "Choose a time in the future.";
  if (at > now + MAX_STATUS_HOURS * 3_600_000) return "A status can last at most 8 days.";
  return null;
}

/** A status as the client holds it. */
export interface UserStatus {
  emoji: string;
  text: string;
  /** ISO time, or null when it doesn't clear. */
  clearAt: string | null;
}

/** Sent to workspace:{id} when someone's status changes (AC-58). The user id only. */
export const StatusChanged = z.strictObject({
  type: z.literal("status.changed"),
  userId: z.uuid(),
  v: z.literal(1),
});
export type StatusChanged = z.infer<typeof StatusChanged>;

/** A `status.changed` broadcast, or null. Contract keys only, as `parseMentionCreated`. */
export function parseStatusChanged(payload: unknown): StatusChanged | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { type, userId, v } = payload as Record<string, unknown>;
  const parsed = StatusChanged.safeParse({ type, userId, v });
  return parsed.success ? parsed.data : null;
}
