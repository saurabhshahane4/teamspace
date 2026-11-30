import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChannelKind, ChannelVisibility } from "@/lib/contracts/channels";
import { readDms } from "@/lib/sidebar/read";
import type { Database } from "@/lib/supabase/database.types";
import { isEmptyQuery, type ParsedQuery } from "./query";

// Search as the page uses it (AC-48; docs/api.md §4 "Search"; ADR-0018). Every read here runs as
// the signed-in person (the server client in a page, the browser client for "Show more"): the
// function decides which messages they may read, and the author names, `from:` names and
// membership flags come from tables under their own row-level security. There is no endpoint.

type Db = SupabaseClient<Database>;

/** Results per page; the function is asked for one more to know whether there is a next page. */
export const SEARCH_PAGE = 20;

/** The last row of a page: where the next one starts (keyset on `(created_at, id)`). */
export interface SearchCursor {
  at: string;
  id: string;
}

export interface SearchResult {
  id: string;
  channelId: string;
  /** Set for a thread reply; the result opens the thread of this message. */
  parentId: string | null;
  body: string;
  createdAt: string;
  editedAt: string | null;
  /** null when the searcher can't read the author's profile (AC-09: a guest, or a former member). */
  author: { id: string; displayName: string; avatarColor: number } | null;
  channel: {
    id: string;
    kind: ChannelKind;
    visibility: ChannelVisibility;
    /** "general" for a channel (the page adds the #), the other people's names for a conversation. */
    label: string;
    /** A member of the channel. A public channel they could still join is "Not joined". */
    joined: boolean;
  };
}

export interface SearchPage {
  results: SearchResult[];
  next: SearchCursor | null;
}

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`);

/**
 * `from:@name`: the people in the workspace whose display name, or any word of it, starts with the
 * text. Read under the searcher's own row-level security, so a name they can't see matches no one
 * (a guest can't look up someone they share no channel with).
 */
export async function resolveAuthors(db: Db, workspaceId: string, name: string): Promise<string[]> {
  const like = escapeLike(name.trim());
  const base = () =>
    db
      .from("profile")
      .select("id, workspace_member!inner(workspace_id)")
      .eq("workspace_member.workspace_id", workspaceId)
      .limit(50);
  const [first, second] = await Promise.all([
    base().ilike("display_name", `${like}%`),
    base().ilike("display_name", `% ${like}%`),
  ]);
  if (first.error) throw first.error;
  if (second.error) throw second.error;
  return [...new Set([...(first.data ?? []), ...(second.data ?? [])].map((row) => row.id))];
}

export async function searchMessages(
  db: Db,
  workspaceId: string,
  query: ParsedQuery,
  viewerId: string,
  cursor: SearchCursor | null = null,
): Promise<SearchPage> {
  if (isEmptyQuery(query)) return { results: [], next: null };

  let authors: string[] | undefined;
  if (query.from !== null) {
    authors = await resolveAuthors(db, workspaceId, query.from);
    if (authors.length === 0) return { results: [], next: null };
  }

  const { data, error } = await db.rpc("search_messages", {
    ws: workspaceId,
    p_words: query.words,
    p_phrases: query.phrases,
    ...(query.prefix !== null ? { p_prefix: query.prefix } : {}),
    ...(query.inChannel !== null ? { p_in: query.inChannel } : {}),
    ...(authors ? { p_authors: authors } : {}),
    ...(cursor ? { p_before_at: cursor.at, p_before_id: cursor.id } : {}),
    p_limit: SEARCH_PAGE + 1,
  });
  if (error) throw error;
  const rows = data ?? [];
  const page = rows.slice(0, SEARCH_PAGE);
  const last = page.at(-1);
  const next =
    rows.length > SEARCH_PAGE && last ? { at: last.created_at, id: last.message_id } : null;
  if (page.length === 0) return { results: [], next: null };

  const authorIds = [...new Set(page.map((row) => row.author_id))];
  const channelIds = [...new Set(page.map((row) => row.channel_id))];
  const conversations = page.some((row) => row.channel_kind !== "channel");
  const [people, member, dms] = await Promise.all([
    db.from("profile").select("id, display_name, avatar_color").in("id", authorIds),
    db
      .from("channel_member")
      .select("channel_id")
      .eq("user_id", viewerId)
      .in("channel_id", channelIds),
    conversations ? readDms(db, workspaceId) : Promise.resolve([]),
  ]);
  if (people.error) throw people.error;
  if (member.error) throw member.error;
  const names = new Map((people.data ?? []).map((person) => [person.id, person]));
  const joined = new Set((member.data ?? []).map((row) => row.channel_id));
  const titles = new Map(dms.map((dm) => [dm.id, dm.title]));

  return {
    results: page.map((row): SearchResult => {
      const person = names.get(row.author_id);
      return {
        id: row.message_id,
        channelId: row.channel_id,
        parentId: row.parent_id ?? null,
        body: row.body,
        createdAt: row.created_at,
        editedAt: row.edited_at ?? null,
        author: person
          ? { id: person.id, displayName: person.display_name, avatarColor: person.avatar_color }
          : null,
        channel: {
          id: row.channel_id,
          kind: row.channel_kind,
          visibility: row.channel_visibility,
          label:
            row.channel_kind === "channel"
              ? (row.channel_name ?? "")
              : (titles.get(row.channel_id) ?? "Direct message"),
          joined: joined.has(row.channel_id),
        },
      };
    }),
    next,
  };
}

/** Where a result opens (AC-49): the channel or conversation at the message; a reply in its thread. */
export function resultHref(workspaceId: string, result: SearchResult): string {
  const base = `/w/${workspaceId}/c/${result.channelId}`;
  return result.parentId
    ? `${base}?at=${result.parentId}&thread=${result.parentId}&reply=${result.id}`
    : `${base}?at=${result.id}`;
}
