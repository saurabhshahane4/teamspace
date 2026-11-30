import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChannelKind, ChannelVisibility } from "@/lib/contracts/channels";
import { mentionIds } from "@/lib/messages/parts";
import { readDms } from "@/lib/sidebar/read";
import type { Database } from "@/lib/supabase/database.types";
import type { ActivityKind } from "./href";
import { plainText } from "./plain";

// The Activity view's reads (AC-51; docs/api.md §4 "Activity"; docs/screens.md SCR-11). Every read
// runs as the signed-in person (the server client in a page, the browser client for "Show more" and
// live updates): `activity_feed` is a `security invoker` function, so it lists only what their own
// `select` on `message` allows, and the author names and conversation titles come from tables under
// their own RLS. There is no endpoint.

type Db = SupabaseClient<Database>;

/** Items per page; the function is asked for one more to know whether there is a next page. */
export const ACTIVITY_PAGE = 20;

/** The last row of a page: where the next one starts (keyset on `(created_at, id)`). */
export interface ActivityCursor {
  at: string;
  id: string;
}

export interface ActivityItem {
  id: string;
  channelId: string;
  /** Set for a reply; it opens the thread of this message. */
  parentId: string | null;
  kind: ActivityKind;
  unread: boolean;
  createdAt: string;
  /** Plain text of the message, mention tokens turned into names (never HTML). */
  excerpt: string;
  /** null when the viewer can't read the author's profile (AC-09). */
  author: { id: string; displayName: string; avatarColor: number } | null;
  channel: {
    kind: ChannelKind;
    visibility: ChannelVisibility;
    /** "general" for a channel (the page adds the #), the other people's names for a conversation. */
    label: string;
  };
}

export interface ActivityPage {
  items: ActivityItem[];
  next: ActivityCursor | null;
}

export async function readActivity(
  db: Db,
  workspaceId: string,
  cursor: ActivityCursor | null = null,
): Promise<ActivityPage> {
  const { data, error } = await db.rpc("activity_feed", {
    ws: workspaceId,
    ...(cursor ? { p_before_at: cursor.at, p_before_id: cursor.id } : {}),
    p_limit: ACTIVITY_PAGE + 1,
  });
  if (error) throw error;
  const rows = data ?? [];
  const page = rows.slice(0, ACTIVITY_PAGE);
  const last = page.at(-1);
  const next =
    rows.length > ACTIVITY_PAGE && last ? { at: last.created_at, id: last.message_id } : null;
  if (page.length === 0) return { items: [], next: null };

  const wanted = new Set<string>();
  for (const row of page) {
    wanted.add(row.author_id);
    for (const id of mentionIds(row.body)) wanted.add(id);
  }
  const conversations = page.some((row) => row.channel_kind !== "channel");
  const [people, dms] = await Promise.all([
    db
      .from("profile")
      .select("id, display_name, avatar_color")
      .in("id", [...wanted]),
    conversations ? readDms(db, workspaceId) : Promise.resolve([]),
  ]);
  if (people.error) throw people.error;
  const byId = new Map((people.data ?? []).map((person) => [person.id, person]));
  const names = new Map((people.data ?? []).map((person) => [person.id, person.display_name]));
  const titles = new Map(dms.map((dm) => [dm.id, dm.title]));

  return {
    items: page.map((row): ActivityItem => {
      const person = byId.get(row.author_id);
      return {
        id: row.message_id,
        channelId: row.channel_id,
        parentId: row.parent_id ?? null,
        kind: row.kind === "mention" || row.kind === "dm" ? row.kind : "reply",
        unread: row.unread,
        createdAt: row.created_at,
        // A message of files only has no text (AC-55, Q-S12-5).
        excerpt: plainText(row.body, names) || "Sent an attachment",
        author: person
          ? { id: person.id, displayName: person.display_name, avatarColor: person.avatar_color }
          : null,
        channel: {
          kind: row.channel_kind,
          visibility: row.channel_visibility,
          label:
            row.channel_kind === "channel"
              ? (row.channel_name ?? "")
              : (titles.get(row.channel_id) ?? "Direct message"),
        },
      };
    }),
    next,
  };
}

/** The unread count the sidebar starts from. */
export async function readUnreadCount(db: Db, workspaceId: string): Promise<number> {
  const { data } = await db.rpc("activity_unread_count", { ws: workspaceId });
  return data ?? 0;
}

/** The viewer's muted channels and conversations (own rows under RLS). */
export async function readMutedIds(db: Db): Promise<string[]> {
  const { data } = await db.from("channel_mute").select("channel_id");
  return (data ?? []).map((row) => row.channel_id);
}
