import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { dmTitle } from "@/lib/channels/label";
import { DmParticipant } from "@/lib/contracts/channels";
import type { Database } from "@/lib/supabase/database.types";

// The sidebar's "Direct messages" section (SCR-02, Q-S9-12): `dm_state` under RLS, so only the
// caller's own conversations come back (AC-45). Channels still come from `sidebar_state`.

export interface SidebarDm {
  id: string;
  kind: "dm" | "group_dm";
  /** The other participants' names, which is what the row shows. */
  title: string;
  unreadCount: number;
  mentionCount: number;
  participants: DmParticipant[];
}

type DmStateRow = Database["public"]["Functions"]["dm_state"]["Returns"][number];

const Participants = z.array(DmParticipant);

/** `dm_state` rows as sidebar rows. A row whose participants don't parse shows no names, not an error. */
export function toSidebarDms(rows: readonly DmStateRow[] | null): SidebarDm[] {
  return (rows ?? [])
    .filter((row) => row.kind !== "channel")
    .map((row) => {
      const parsed = Participants.safeParse(row.participants);
      const participants = parsed.success ? parsed.data : [];
      return {
        id: row.id,
        kind: row.kind === "group_dm" ? "group_dm" : "dm",
        title: dmTitle(participants),
        unreadCount: row.unread_count,
        mentionCount: row.mention_count,
        participants,
      };
    });
}

/** The caller's conversations in a workspace, under their own session (RLS). */
export async function readDms(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
): Promise<SidebarDm[]> {
  const { data } = await supabase.rpc("dm_state", { ws: workspaceId });
  return toSidebarDms(data);
}

/** The unread and mention counts of channels and conversations together, for the live providers. */
export function countMaps(
  channels: readonly { id: string; unreadCount?: number; mentionCount?: number }[],
  dms: readonly SidebarDm[],
) {
  const all = [...channels, ...dms];
  return {
    unread: Object.fromEntries(all.map((c) => [c.id, c.unreadCount ?? 0])),
    mention: Object.fromEntries(all.map((c) => [c.id, c.mentionCount ?? 0])),
  };
}
