import type { SupabaseClient } from "@supabase/supabase-js";
import type { Message, WorkspaceRole } from "@/lib/contracts/messages";
import type { Database } from "@/lib/supabase/database.types";
import { mentionIds } from "./parts";
import { recentRepliers, type Replier } from "./reply-summary";

type Db = SupabaseClient<Database>;

const COLUMNS =
  "id, channel_id, parent_id, author_id, body, seq, change_seq, created_at, edited_at, deleted_at, reply_count, last_reply_at, client_msg_id, kind, system_text, author:profile!message_author_id_fkey(display_name, avatar_color), attachments:attachment(id, name, size_bytes, kind, content_type, position)";

export const PAGE_SIZE = 50;
const CATCH_UP_PAGE = 200;

const select = (db: Db) => db.from("message").select(COLUMNS);
type Row = NonNullable<Awaited<ReturnType<typeof select>>["data"]>[number];

/**
 * Maps rows read as the caller (RLS decides what they see; docs/api.md §4) to the `Message`
 * contract. `viewerId` decides which messages carry their `clientMsgId`.
 */
async function toMessages(db: Db, workspaceId: string, viewerId: string, rows: Row[]) {
  const [roles, repliers] = await Promise.all([
    rolesOf(db, workspaceId, [...new Set(rows.map((r) => r.author_id))]),
    repliersOf(
      db,
      rows.filter((r) => r.parent_id === null && r.reply_count > 0).map((r) => r.id),
    ),
  ]);
  return rows.map((row): Message => ({
    id: row.id,
    channelId: row.channel_id,
    parentId: row.parent_id,
    author: {
      id: row.author_id,
      displayName: row.author?.display_name ?? "",
      avatarColor: row.author?.avatar_color ?? 0,
      role: roles.get(row.author_id) ?? "member",
    },
    body: row.deleted_at ? "" : row.body,
    seq: row.seq,
    changeSeq: row.change_seq,
    createdAt: row.created_at,
    editedAt: row.edited_at,
    deleted: row.deleted_at !== null,
    replyCount: row.reply_count,
    lastReplyAt: row.last_reply_at,
    // AC-95: the most recent different repliers, read under RLS like the replies themselves.
    repliers: repliers.get(row.id) ?? [],
    // The ids in the body's tokens (docs/plans/slice-5.md Q-S5-6); a deleted message has none.
    mentions: row.deleted_at ? [] : mentionIds(row.body),
    // AC-55, AC-56: the files, in upload order, read under RLS (only attached files of a readable
    // channel show). Never a URL: a file opens through /api/attachments/:id/content (AC-57).
    attachments: row.deleted_at
      ? []
      : [...(row.attachments ?? [])]
          .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
          .map((file) => ({
            id: file.id,
            name: file.name,
            size: file.size_bytes,
            kind: file.kind === "image" ? ("image" as const) : ("file" as const),
            contentType: file.content_type ?? "application/octet-stream",
          })),
    ...(row.author_id === viewerId ? { clientMsgId: row.client_msg_id } : {}),
    // AC-64: a system line (the topic changed) carries its words as data; the client writes the sentence.
    kind: row.kind === "system" ? ("system" as const) : ("user" as const),
    system:
      row.kind === "system" && !row.deleted_at
        ? { event: "topic_changed" as const, topic: row.system_text ?? "" }
        : null,
  }));
}

/** Replies read per parent to find its 3 most recent different repliers (AC-95). */
const REPLIES_SCANNED = 20;

/**
 * AC-95 · each parent's up to 3 most recent different repliers, from one read of the newest live
 * replies of all of them, as the caller (RLS on `message` and `profile`; no new column or view,
 * docs/decisions.md VP-2). A parent whose newest 20 replies are all by one or two people shows
 * those. A failed read leaves the faces out; the count and time still show.
 */
async function repliersOf(db: Db, parentIds: string[]): Promise<Map<string, Replier[]>> {
  const byParent = new Map<string, Replier[]>();
  if (parentIds.length === 0) return byParent;
  const { data, error } = await db
    .from("message")
    .select(
      "parent_id, author_id, seq, author:profile!message_author_id_fkey(display_name, avatar_color)",
    )
    .in("parent_id", parentIds)
    .is("deleted_at", null)
    .order("seq", { ascending: false })
    .limit(Math.min(parentIds.length * REPLIES_SCANNED, 1_000));
  if (error || !data) return byParent;
  const replies = new Map<string, { author: Replier; seq: number }[]>();
  for (const row of data) {
    if (!row.parent_id) continue;
    const list = replies.get(row.parent_id) ?? [];
    list.push({
      seq: row.seq,
      author: {
        id: row.author_id,
        displayName: row.author?.display_name ?? "",
        avatarColor: row.author?.avatar_color ?? 0,
      },
    });
    replies.set(row.parent_id, list);
  }
  for (const [parentId, list] of replies) byParent.set(parentId, recentRepliers(list));
  return byParent;
}

async function rolesOf(db: Db, workspaceId: string, userIds: string[]) {
  const roles = new Map<string, WorkspaceRole>();
  if (userIds.length === 0) return roles;
  const { data, error } = await db
    .from("workspace_member")
    .select("user_id, role")
    .eq("workspace_id", workspaceId)
    .in("user_id", userIds);
  if (error) throw error;
  for (const row of data ?? []) roles.set(row.user_id, row.role);
  return roles;
}

/**
 * Messages by id, as the caller: RLS decides which come back, so a message the caller can no longer
 * read is simply missing (AC-60, AC-61). The database's order; callers sort.
 */
export async function messagesByIds(
  db: Db,
  workspaceId: string,
  ids: string[],
  viewerId: string,
): Promise<Message[]> {
  if (ids.length === 0) return [];
  const { data, error } = await select(db).in("id", ids);
  if (error) throw error;
  return toMessages(db, workspaceId, viewerId, data ?? []);
}

/** The latest top-level messages of a channel, oldest first (SCR-04, basic AC-17). */
export async function latestMessages(
  db: Db,
  workspaceId: string,
  channelId: string,
  viewerId: string,
): Promise<Message[]> {
  const { data, error } = await select(db)
    .eq("channel_id", channelId)
    .is("parent_id", null)
    // A deleted message is listed only while it has replies, as a placeholder (AC-36, ADR-0007).
    .or("deleted_at.is.null,reply_count.gt.0")
    .order("seq", { ascending: false })
    .limit(PAGE_SIZE);
  if (error) throw error;
  return toMessages(db, workspaceId, viewerId, (data ?? []).reverse());
}

/** One message by id, or null when it doesn't exist or the caller can't see it. */
export async function messageById(
  db: Db,
  workspaceId: string,
  messageId: string,
  viewerId: string,
): Promise<Message | null> {
  const { data, error } = await select(db).eq("id", messageId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const [message] = await toMessages(db, workspaceId, viewerId, [data]);
  return message;
}

/** The page of top-level messages before `beforeSeq`, oldest first (AC-19, keyset on seq). */
export async function olderMessages(
  db: Db,
  workspaceId: string,
  channelId: string,
  viewerId: string,
  beforeSeq: number,
): Promise<Message[]> {
  const { data, error } = await select(db)
    .eq("channel_id", channelId)
    .is("parent_id", null)
    .or("deleted_at.is.null,reply_count.gt.0")
    .lt("seq", beforeSeq)
    .order("seq", { ascending: false })
    .limit(PAGE_SIZE);
  if (error) throw error;
  return toMessages(db, workspaceId, viewerId, (data ?? []).reverse());
}

/**
 * The page of top-level messages after `afterSeq`, oldest first: scrolling down after opening at
 * the first unread (AC-27; docs/plans/slice-6.md 4.3). Keyset on seq, as `olderMessages`.
 */
export async function newerMessages(
  db: Db,
  workspaceId: string,
  channelId: string,
  viewerId: string,
  afterSeq: number,
): Promise<Message[]> {
  const { data, error } = await select(db)
    .eq("channel_id", channelId)
    .is("parent_id", null)
    .or("deleted_at.is.null,reply_count.gt.0")
    .gt("seq", afterSeq)
    .order("seq", { ascending: true })
    .limit(PAGE_SIZE);
  if (error) throw error;
  return toMessages(db, workspaceId, viewerId, data ?? []);
}

/**
 * Top-level messages created, edited or deleted after `since` (change_seq), oldest change first:
 * the catch-up read after a reconnect or a gap (NFR-Reconnect; api.md §4). Deleted rows are
 * included so the client can remove them. Pages through large gaps.
 */
export async function changesSince(
  db: Db,
  workspaceId: string,
  channelId: string,
  viewerId: string,
  since: number,
): Promise<Message[]> {
  const all: Message[] = [];
  let after = since;
  for (;;) {
    const { data, error } = await select(db)
      .eq("channel_id", channelId)
      .is("parent_id", null)
      .gt("change_seq", after)
      .order("change_seq", { ascending: true })
      .limit(CATCH_UP_PAGE);
    if (error) throw error;
    const rows = data ?? [];
    all.push(...(await toMessages(db, workspaceId, viewerId, rows)));
    if (rows.length < CATCH_UP_PAGE) return all;
    after = rows.at(-1)!.change_seq;
  }
}

/**
 * The replies of a thread, oldest first (SCR-05; api.md §4 "Thread replies"). RLS on `message`
 * decides: someone who can't read the channel gets no rows (AC-21). Deleted replies are left out,
 * like deleted top-level messages without replies. Keyset on seq (ADR-0007) after `afterSeq`.
 */
export async function threadReplies(
  db: Db,
  workspaceId: string,
  parentId: string,
  viewerId: string,
  afterSeq = 0,
): Promise<Message[]> {
  const { data, error } = await select(db)
    .eq("parent_id", parentId)
    .is("deleted_at", null)
    .gt("seq", afterSeq)
    .order("seq", { ascending: true })
    .limit(PAGE_SIZE);
  if (error) throw error;
  return toMessages(db, workspaceId, viewerId, data ?? []);
}

/** Messages on either side of the first unread when a channel opens (api.md §4, ADR-0007). */
export const AROUND_UNREAD = 25;

/**
 * Opening at the first unread (AC-27; api.md §4): up to 25 top-level messages with
 * `seq <= lastReadSeq` and up to 25 with `seq > lastReadSeq`, oldest first, read as the caller
 * (RLS decides). Deleted messages show only as placeholders for their replies, as in the other
 * channel reads. Older pages load with `olderMessages`, newer ones with `newerMessages`.
 */
export async function messagesAroundUnread(
  db: Db,
  workspaceId: string,
  channelId: string,
  viewerId: string,
  lastReadSeq: number,
): Promise<Message[]> {
  const [before, after] = await Promise.all([
    select(db)
      .eq("channel_id", channelId)
      .is("parent_id", null)
      .or("deleted_at.is.null,reply_count.gt.0")
      .lte("seq", lastReadSeq)
      .order("seq", { ascending: false })
      .limit(AROUND_UNREAD),
    select(db)
      .eq("channel_id", channelId)
      .is("parent_id", null)
      .or("deleted_at.is.null,reply_count.gt.0")
      .gt("seq", lastReadSeq)
      .order("seq", { ascending: true })
      .limit(AROUND_UNREAD),
  ]);
  if (before.error) throw before.error;
  if (after.error) throw after.error;
  const rows = [...(before.data ?? []).reverse(), ...(after.data ?? [])];
  return toMessages(db, workspaceId, viewerId, rows);
}

/**
 * Opening a channel at one message (AC-49; docs/api.md §4 "Open at a message"): the top-level
 * messages on either side of `seq`, the message itself included, oldest first, read as the caller.
 * It is the same window as opening at the first unread, with the message in place of the line.
 * `hasOlder` and `hasNewer` say whether a full half was returned, so there may be more.
 */
export async function messagesAround(
  db: Db,
  workspaceId: string,
  channelId: string,
  viewerId: string,
  seq: number,
) {
  const messages = await messagesAroundUnread(db, workspaceId, channelId, viewerId, seq);
  return {
    messages,
    hasOlder: messages.filter((m) => m.seq <= seq).length >= AROUND_UNREAD,
    hasNewer: messages.filter((m) => m.seq > seq).length >= AROUND_UNREAD,
  };
}
