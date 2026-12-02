import { z } from "zod";

// Slice 19 contracts (docs/api.md §3.5e, §6; docs/plans/slice-19.md; ADR-0025): scheduled messages
// (AC-93) and reminders (AC-94). The browser works out preset times in the reader's time zone and
// sends an ISO time; the database checks the same limits again.

/** A time may be at most this many days ahead (Q-S19-3). */
export const MAX_TIMER_DAYS = 120;
/** Waiting scheduled messages, and waiting reminders, per person (Q-S19-3). */
export const MAX_PENDING_TIMERS = 100;
export const MAX_BODY = 4000;

const when = z.iso.datetime({ offset: true });

/** `POST /api/scheduled`. `requestId` makes a retried request create nothing new. */
export const ScheduleMessageBody = z.strictObject({
  channelId: z.uuid(),
  parentId: z.uuid().nullable().optional(),
  body: z
    .string()
    .refine((value) => value.trim().length > 0, "Write a message first.")
    .refine((value) => value.length <= MAX_BODY, "Messages can be up to 4,000 characters."),
  sendAt: when,
  requestId: z.uuid(),
});
export type ScheduleMessageBody = z.infer<typeof ScheduleMessageBody>;

/** `PATCH /api/scheduled/:id`: new text, a new time, or both. */
export const UpdateScheduledBody = z
  .strictObject({
    body: z
      .string()
      .refine((value) => value.trim().length > 0, "Write a message first.")
      .refine((value) => value.length <= MAX_BODY, "Messages can be up to 4,000 characters.")
      .optional(),
    sendAt: when.optional(),
  })
  .refine((value) => value.body !== undefined || value.sendAt !== undefined, {
    message: "Change the text or the time.",
  });
export type UpdateScheduledBody = z.infer<typeof UpdateScheduledBody>;

/** `POST /api/reminders`. */
export const SetReminderBody = z.strictObject({
  messageId: z.uuid(),
  remindAt: when,
});
export type SetReminderBody = z.infer<typeof SetReminderBody>;

/** `POST /api/reminders/read`: the Activity "Reminder" items that were opened. */
export const RemindersReadBody = z.strictObject({
  reminderIds: z.array(z.uuid()).min(1).max(100),
});

export type ScheduledStatus = "pending" | "sent" | "failed";

/** What the API returns for a scheduled message (the row's own fields; its text is the author's). */
export interface ScheduledMessage {
  id: string;
  channelId: string;
  parentId: string | null;
  body: string;
  sendAt: string;
  status: ScheduledStatus;
  failureCode: string | null;
  messageId: string | null;
  createdAt: string;
}

export interface Reminder {
  id: string;
  messageId: string;
  channelId: string;
  remindAt: string;
  status: "pending" | "fired";
}

/**
 * Why a chosen time can't be used, or null when it can: in the future and at most 120 days away
 * (the database checks the same again).
 */
export function checkTimerTime(at: Date | number, now: number): string | null {
  const time = typeof at === "number" ? at : at.getTime();
  if (!Number.isFinite(time)) return "Choose a date and time.";
  if (time <= now) return "Choose a time in the future.";
  if (time > now + MAX_TIMER_DAYS * 86_400_000)
    return `Choose a time within ${MAX_TIMER_DAYS} days.`;
  return null;
}

/** The codes a failed scheduled message can carry that mean "you can't post there any more". */
const LOST_ACCESS = new Set([
  "channel_not_found",
  "not_a_member",
  "member_deactivated",
  "workspace_not_found",
]);

/** The line SCR-21 shows for a message that wasn't sent (AC-93). */
export function notSentReason(code: string | null): string {
  if (code === null || LOST_ACCESS.has(code)) return "Not sent: you can't post there any more.";
  if (code === "invalid_parent") return "Not sent: the thread it replied to was deleted.";
  if (code === "message_too_long") return "Not sent: the message is longer than 4,000 characters.";
  return "Not sent.";
}

/** Sent to user:{id} when a reminder fires (AC-94). Ids only: the tab reads the message under RLS. */
export const ReminderFired = z.strictObject({
  type: z.literal("reminder.fired"),
  reminderId: z.uuid(),
  messageId: z.uuid(),
  channelId: z.uuid(),
  v: z.literal(1),
});
export type ReminderFired = z.infer<typeof ReminderFired>;

/** Sent to user:{id} when one of the person's scheduled messages or reminders changes. */
export const TimersChanged = z.strictObject({
  type: z.literal("timers.changed"),
  kind: z.enum(["scheduled", "reminder"]),
  /** The row's id. Not `id`: Realtime adds a delivery field of that name. */
  timerId: z.uuid(),
  v: z.literal(1),
});
export type TimersChanged = z.infer<typeof TimersChanged>;

function keys<T>(payload: unknown, names: readonly string[], schema: z.ZodType<T>): T | null {
  if (typeof payload !== "object" || payload === null) return null;
  const record = payload as Record<string, unknown>;
  const picked = Object.fromEntries(names.map((name) => [name, record[name]]));
  const parsed = schema.safeParse(picked);
  return parsed.success ? parsed.data : null;
}

// Database broadcasts carry Realtime's own delivery fields; only the contract's keys are checked.
export const parseReminderFired = (payload: unknown) =>
  keys(payload, ["type", "reminderId", "messageId", "channelId", "v"], ReminderFired);
export const parseTimersChanged = (payload: unknown) =>
  keys(payload, ["type", "kind", "timerId", "v"], TimersChanged);
