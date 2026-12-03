import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

// AC-113 (ADR-0029, TL-4) · the DMs tab's last message per conversation. One read of the caller's
// conversations with their newest top-level, not-deleted user message embedded (PostgREST limits an
// embedded resource per parent row), under the caller's own session: RLS on `channel` and `message`
// lets through only conversations they're in. No service role, no new SQL function. The body is
// returned as stored and rendered as text by the caller (security rule 7).

export interface LastMessage {
  authorId: string;
  body: string;
  createdAt: string;
}

/** The newest message of each conversation in `ids` the caller can read, by conversation id. */
export async function readDmPreviews(
  supabase: SupabaseClient<Database>,
  ids: readonly string[],
): Promise<Record<string, LastMessage>> {
  if (ids.length === 0) return {};
  const { data, error } = await supabase
    .from("channel")
    .select("id, message!message_channel_id_fkey(author_id, body, created_at)")
    .in("id", [...ids])
    .is("message.parent_id", null)
    .is("message.deleted_at", null)
    .eq("message.kind", "user")
    .order("created_at", { referencedTable: "message", ascending: false })
    .limit(1, { referencedTable: "message" });
  if (error) throw error;
  const previews: Record<string, LastMessage> = {};
  for (const row of data ?? []) {
    const last = row.message[0];
    if (last) {
      previews[row.id] = { authorId: last.author_id, body: last.body, createdAt: last.created_at };
    }
  }
  return previews;
}
