import type { SupabaseClient } from "@supabase/supabase-js";
import { plainText } from "@/lib/activity/plain";
import type { ChannelKind, ChannelVisibility } from "@/lib/contracts/channels";
import { mentionIds } from "@/lib/messages/parts";
import { messagesByIds } from "@/lib/messages/read";
import { readDms } from "@/lib/sidebar/read";
import type { Database } from "@/lib/supabase/database.types";

// The Saved page's reads (AC-61; docs/api.md §4 "Saved"; docs/screens.md SCR-16). Every read runs as
// the signed-in person (the server client in the page, the browser client for "Show more" and live
// updates): `saved_message` is private to its owner and hides what they can no longer read (RLS), the
// messages, authors and channels are read under their own policies too. There is no endpoint.

type Db = SupabaseClient<Database>;

/** Items per page; one more is asked for to know whether there is a next page. */
export const SAVED_PAGE = 20;

/** The last row of a page: where the next one starts (keyset on `(created_at, message_id)`). */
export interface SavedCursor {
  at: string;
  id: string;
}

export interface SavedItem {
  id: string;
  channelId: string;
  /** Set for a reply; the link opens its thread. */
  parentId: string | null;
  /** When the person saved it. */
  savedAt: string;
  createdAt: string;
  /** Plain text of the message, mention tokens turned into names (never HTML). */
  excerpt: string;
  author: { id: string; displayName: string; avatarColor: number } | null;
  channel: { kind: ChannelKind; visibility: ChannelVisibility; label: string };
}

export interface SavedPage {
  items: SavedItem[];
  next: SavedCursor | null;
}

export async function readSaved(
  db: Db,
  workspaceId: string,
  viewerId: string,
  cursor: SavedCursor | null = null,
): Promise<SavedPage> {
  let query = db
    .from("saved_message")
    .select(
      "message_id, created_at, channel:channel!inner(id, name, kind, visibility, workspace_id)",
    )
    .eq("channel.workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .order("message_id", { ascending: false })
    .limit(SAVED_PAGE + 1);
  if (cursor)
    query = query.or(
      `created_at.lt.${cursor.at},and(created_at.eq.${cursor.at},message_id.lt.${cursor.id})`,
    );
  const { data, error } = await query;
  if (error) throw error;
  const rows = data ?? [];
  const page = rows.slice(0, SAVED_PAGE);
  const last = page.at(-1);
  const next =
    rows.length > SAVED_PAGE && last ? { at: last.created_at, id: last.message_id } : null;
  if (page.length === 0) return { items: [], next: null };

  const messages = await messagesByIds(
    db,
    workspaceId,
    page.map((row) => row.message_id),
    viewerId,
  );
  const byId = new Map(messages.map((message) => [message.id, message]));

  const wanted = new Set<string>();
  for (const message of messages) for (const id of mentionIds(message.body)) wanted.add(id);
  const conversations = page.some((row) => row.channel?.kind !== "channel");
  const [people, dms] = await Promise.all([
    wanted.size > 0
      ? db
          .from("profile")
          .select("id, display_name")
          .in("id", [...wanted])
      : Promise.resolve({ data: [] as { id: string; display_name: string }[], error: null }),
    conversations ? readDms(db, workspaceId) : Promise.resolve([]),
  ]);
  if (people.error) throw people.error;
  const names = new Map((people.data ?? []).map((person) => [person.id, person.display_name]));
  const titles = new Map(dms.map((dm) => [dm.id, dm.title]));

  return {
    items: page.flatMap((row): SavedItem[] => {
      const message = byId.get(row.message_id);
      // Gone from what the person can read, or deleted: not listed (AC-61).
      if (!message || message.deleted || !row.channel) return [];
      return [
        {
          id: message.id,
          channelId: message.channelId,
          parentId: message.parentId,
          savedAt: row.created_at,
          createdAt: message.createdAt,
          // A message of files only has no text (AC-55, Q-S12-5).
          excerpt:
            plainText(message.body, names) || (message.attachments.length > 0 ? "Sent a file" : ""),
          author: message.author.displayName
            ? {
                id: message.author.id,
                displayName: message.author.displayName,
                avatarColor: message.author.avatarColor,
              }
            : null,
          channel: {
            kind: row.channel.kind,
            visibility: row.channel.visibility,
            label:
              row.channel.kind === "channel"
                ? row.channel.name
                : (titles.get(row.channel.id) ?? "Direct message"),
          },
        },
      ];
    }),
    next,
  };
}
