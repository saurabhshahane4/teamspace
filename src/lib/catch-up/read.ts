import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChannelKind, ChannelVisibility } from "@/lib/contracts/channels";
import type { Message } from "@/lib/contracts/messages";
import { messagesByIds } from "@/lib/messages/read";
import { readDms } from "@/lib/sidebar/read";
import type { Database } from "@/lib/supabase/database.types";

// The Unreads and Threads views' reads (AC-86, AC-87; docs/api.md §4 "Unreads", "Threads";
// docs/screens.md SCR-19, SCR-20). Every read runs as the signed-in person (the server client in the
// page, the browser client for live updates): `unread_conversations`, `followed_threads` and
// `thread_unread_count` are `security invoker`, and the messages, authors and titles are read under
// their own policies, so nothing the person can't read now is ever returned (AC-21). No endpoint.

type Db = SupabaseClient<Database>;

/** Unread messages shown per conversation; the rest open in the conversation (AC-86). */
export const UNREADS_PER_CONVERSATION = 50;
/** Latest replies shown per followed thread (AC-87). */
export const THREAD_REPLIES_SHOWN = 3;
/** Threads per page; one more is asked for to know whether there is a next page. */
export const THREADS_PAGE = 20;

export interface ConversationRef {
  id: string;
  kind: ChannelKind;
  visibility: ChannelVisibility;
  /** "general" for a channel; the people's names for a direct message. */
  label: string;
}

export interface UnreadConversation extends ConversationRef {
  unreadCount: number;
  mentionCount: number;
  muted: boolean;
  /** The unread messages shown, oldest first (the newest 50 of them). */
  messages: Message[];
  /** Unread messages before the ones shown, which open in the conversation. */
  more: number;
  /** The newest seq shown: "Mark as read" never marks what the person wasn't shown. */
  newestSeq: number;
}

export interface FollowedThread {
  id: string;
  conversation: ConversationRef;
  lastReplyAt: string;
  replyCount: number;
  unreadCount: number;
  muted: boolean;
  /** The thread's first message (a thread the person can't read any more isn't listed). */
  parent: Message;
  /** The latest replies, oldest first. */
  replies: Message[];
}

export interface ThreadsCursor {
  at: string;
  id: string;
}

export interface ThreadsPage {
  threads: FollowedThread[];
  next: ThreadsCursor | null;
}

async function titles(db: Db, workspaceId: string, kinds: ChannelKind[]) {
  if (!kinds.some((kind) => kind !== "channel")) return new Map<string, string>();
  const dms = await readDms(db, workspaceId);
  return new Map(dms.map((dm) => [dm.id, dm.title]));
}

/** AC-86: the conversations with unread messages, most recently active first, with their messages. */
export async function readUnreads(
  db: Db,
  workspaceId: string,
  viewerId: string,
): Promise<UnreadConversation[]> {
  const { data, error } = await db.rpc("unread_conversations", { ws: workspaceId });
  if (error) throw error;
  const rows = data ?? [];
  if (rows.length === 0) return [];

  const [names, pages] = await Promise.all([
    titles(
      db,
      workspaceId,
      rows.map((row) => row.kind),
    ),
    Promise.all(
      rows.map(async (row) => {
        const ids = await db
          .from("message")
          .select("id, seq")
          .eq("channel_id", row.channel_id)
          .is("parent_id", null)
          .is("deleted_at", null)
          .eq("kind", "user")
          .gt("seq", row.last_read_seq)
          .order("seq", { ascending: false })
          .limit(UNREADS_PER_CONVERSATION);
        if (ids.error) throw ids.error;
        return ids.data ?? [];
      }),
    ),
  ]);
  const messages = await messagesByIds(
    db,
    workspaceId,
    pages.flat().map((row) => row.id),
    viewerId,
  );
  const byChannel = new Map<string, Message[]>();
  for (const message of messages) {
    const list = byChannel.get(message.channelId) ?? [];
    list.push(message);
    byChannel.set(message.channelId, list);
  }

  return rows.flatMap((row, index): UnreadConversation[] => {
    const shown = (byChannel.get(row.channel_id) ?? []).sort((a, b) => a.seq - b.seq);
    // Read again between the two reads and nothing is left: not listed.
    if (shown.length === 0) return [];
    const others = shown.filter((message) => message.author.id !== viewerId).length;
    return [
      {
        id: row.channel_id,
        kind: row.kind,
        visibility: row.visibility,
        label:
          row.kind === "channel"
            ? (row.name ?? "")
            : (names.get(row.channel_id) ?? "Direct message"),
        unreadCount: row.unread_count,
        mentionCount: row.mention_count,
        muted: row.muted,
        messages: shown,
        more: Math.max(0, row.unread_count - others),
        newestSeq: pages[index].reduce((max, item) => Math.max(max, item.seq), 0),
      },
    ];
  });
}

/** AC-87: a page of followed threads, most recent reply first, each with its parent and 3 replies. */
export async function readThreads(
  db: Db,
  workspaceId: string,
  viewerId: string,
  cursor: ThreadsCursor | null = null,
): Promise<ThreadsPage> {
  const { data, error } = await db.rpc("followed_threads", {
    ws: workspaceId,
    p_before_at: cursor?.at,
    p_before_id: cursor?.id,
    p_limit: THREADS_PAGE + 1,
  });
  if (error) throw error;
  const rows = data ?? [];
  const page = rows.slice(0, THREADS_PAGE);
  const last = page.at(-1);
  const next =
    rows.length > THREADS_PAGE && last ? { at: last.last_reply_at, id: last.thread_id } : null;
  if (page.length === 0) return { threads: [], next: null };

  const [names, latest] = await Promise.all([
    titles(
      db,
      workspaceId,
      page.map((row) => row.channel_kind),
    ),
    Promise.all(
      page.map(async (row) => {
        const ids = await db
          .from("message")
          .select("id")
          .eq("parent_id", row.thread_id)
          .is("deleted_at", null)
          .order("seq", { ascending: false })
          .limit(THREAD_REPLIES_SHOWN);
        if (ids.error) throw ids.error;
        return (ids.data ?? []).map((reply) => reply.id);
      }),
    ),
  ]);
  const messages = await messagesByIds(
    db,
    workspaceId,
    [...page.map((row) => row.thread_id), ...latest.flat()],
    viewerId,
  );
  const byId = new Map(messages.map((message) => [message.id, message]));

  return {
    threads: page.flatMap((row, index): FollowedThread[] => {
      const parent = byId.get(row.thread_id);
      if (!parent) return [];
      return [
        {
          id: row.thread_id,
          conversation: {
            id: row.channel_id,
            kind: row.channel_kind,
            visibility: row.channel_visibility,
            label:
              row.channel_kind === "channel"
                ? (row.channel_name ?? "")
                : (names.get(row.channel_id) ?? "Direct message"),
          },
          lastReplyAt: row.last_reply_at,
          replyCount: row.reply_count,
          unreadCount: row.unread_count,
          muted: row.muted,
          parent,
          replies: latest[index]
            .map((id) => byId.get(id))
            .filter((reply): reply is Message => reply !== undefined)
            .sort((a, b) => a.seq - b.seq),
        },
      ];
    }),
    next,
  };
}

/** AC-89: the Threads entry's mark, read as the person. */
export async function readThreadUnreadCount(db: Db, workspaceId: string): Promise<number> {
  const { data, error } = await db.rpc("thread_unread_count", { ws: workspaceId });
  if (error) throw error;
  return data ?? 0;
}

/** AC-89: how many conversations the Unreads entry marks, read as the person. */
export async function readUnreadConversationCount(db: Db, workspaceId: string): Promise<number> {
  const { data, error } = await db.rpc("unread_conversations", { ws: workspaceId });
  if (error) throw error;
  return (data ?? []).length;
}
