import type { SupabaseClient } from "@supabase/supabase-js";
import { plainText } from "@/lib/activity/plain";
import type { ScheduledStatus } from "@/lib/contracts/timers";
import type { Pick } from "@/lib/messages/compose";
import { mentionIds, toParts } from "@/lib/messages/parts";
import { readDms } from "@/lib/sidebar/read";
import type { Database } from "@/lib/supabase/database.types";

// SCR-21 · Scheduled (AC-93, AC-94): the person's waiting and failed scheduled messages and their
// waiting reminders in this workspace, read as the signed-in person. `scheduled_message` and
// `reminder` show only the reader's own rows (RLS); a reminder's message, its author and the
// conversation names are read under the reader's RLS too, so a reminder on a message they can no
// longer read isn't listed (it is dropped when it comes due). There is no endpoint for reading.

type Db = SupabaseClient<Database>;

export interface ScheduledItem {
  id: string;
  channelId: string;
  parentId: string | null;
  /** The stored body (`<@id>` mention tokens). */
  body: string;
  /** The text to edit: tokens shown as "@Name", with the picks to turn them back. */
  editable: { text: string; picks: Pick[] };
  /** Plain text for the row (never HTML). */
  excerpt: string;
  sendAt: string;
  status: Exclude<ScheduledStatus, "sent">;
  failureCode: string | null;
  /** "#general", a conversation's names, or null when the reader can no longer see it. */
  where: string | null;
}

export interface ReminderItem {
  id: string;
  messageId: string;
  channelId: string;
  parentId: string | null;
  remindAt: string;
  excerpt: string;
  author: string | null;
  where: string | null;
}

export interface ScheduledView {
  messages: ScheduledItem[];
  reminders: ReminderItem[];
}

/** The body as editable text: `<@id>` → "@Name" and the picks that encode it back. */
export function editableBody(
  body: string,
  names: ReadonlyMap<string, string>,
): { text: string; picks: Pick[] } {
  const picks = new Map<string, Pick>();
  const text = toParts(body)
    .map((part) => {
      if (part.type === "text") return part.text;
      const name = names.get(part.userId);
      if (!name) return `<@${part.userId}>`;
      picks.set(part.userId, { id: part.userId, name });
      return `@${name}`;
    })
    .join("");
  return { text, picks: [...picks.values()] };
}

export async function readScheduled(db: Db, workspaceId: string): Promise<ScheduledView> {
  const [scheduled, reminders] = await Promise.all([
    db
      .from("scheduled_message")
      .select("id, channel_id, parent_id, body, send_at, status, failure_code")
      .eq("workspace_id", workspaceId)
      .in("status", ["pending", "failed"])
      .order("send_at")
      .order("id"),
    db
      .from("reminder")
      .select("id, message_id, channel_id, remind_at")
      .eq("workspace_id", workspaceId)
      .eq("status", "pending")
      .order("remind_at")
      .order("id"),
  ]);
  if (scheduled.error) throw scheduled.error;
  if (reminders.error) throw reminders.error;
  const rows = scheduled.data ?? [];
  const pending = reminders.data ?? [];

  const messages = pending.length
    ? await db
        .from("message")
        .select("id, body, author_id, parent_id, deleted_at")
        .in(
          "id",
          pending.map((row) => row.message_id),
        )
    : { data: [], error: null };
  if (messages.error) throw messages.error;
  const byMessage = new Map((messages.data ?? []).map((row) => [row.id, row]));

  const channelIds = [...new Set([...rows, ...pending].map((row) => row.channel_id))];
  const people = new Set<string>();
  for (const row of rows) for (const id of mentionIds(row.body)) people.add(id);
  for (const row of messages.data ?? []) {
    people.add(row.author_id);
    for (const id of mentionIds(row.body)) people.add(id);
  }
  const [channels, profiles] = await Promise.all([
    channelIds.length
      ? db.from("channel").select("id, name, kind").in("id", channelIds)
      : Promise.resolve({ data: [], error: null }),
    people.size
      ? db
          .from("profile")
          .select("id, display_name")
          .in("id", [...people])
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (channels.error) throw channels.error;
  if (profiles.error) throw profiles.error;
  const conversations = (channels.data ?? []).some((row) => row.kind !== "channel");
  const dms = conversations ? await readDms(db, workspaceId) : [];
  const titles = new Map(dms.map((dm) => [dm.id, dm.title]));
  const where = new Map(
    (channels.data ?? []).map((row) => [
      row.id,
      row.kind === "channel" ? `#${row.name}` : (titles.get(row.id) ?? "Direct message"),
    ]),
  );
  const names = new Map((profiles.data ?? []).map((row) => [row.id, row.display_name]));

  return {
    messages: rows.map((row) => ({
      id: row.id,
      channelId: row.channel_id,
      parentId: row.parent_id,
      body: row.body,
      editable: editableBody(row.body, names),
      excerpt: plainText(row.body, names, 300),
      sendAt: row.send_at,
      status: row.status === "failed" ? "failed" : "pending",
      failureCode: row.failure_code,
      where: where.get(row.channel_id) ?? null,
    })),
    reminders: pending.flatMap((row): ReminderItem[] => {
      const message = byMessage.get(row.message_id);
      if (!message || message.deleted_at) return [];
      return [
        {
          id: row.id,
          messageId: row.message_id,
          channelId: row.channel_id,
          parentId: message.parent_id,
          remindAt: row.remind_at,
          excerpt: plainText(message.body, names, 200) || "Sent an attachment",
          author: names.get(message.author_id) ?? null,
          where: where.get(row.channel_id) ?? null,
        },
      ];
    }),
  };
}
