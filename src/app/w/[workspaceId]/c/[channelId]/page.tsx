import { redirect } from "next/navigation";
import { z } from "zod";
import { ChannelScreen } from "@/components/channel/channel-screen";
import { HomeUnreadReporter } from "@/components/workspace/rail-marks";
import { ChannelSidebar, NarrowChannelMenu } from "@/components/sidebar/channel-sidebar";
import { readChannelView } from "@/lib/channels/view";
import type { ChannelView } from "@/lib/contracts/channels";
import { MentionCountsProvider } from "@/lib/mentions/counts";
import {
  AROUND_UNREAD,
  latestMessages,
  messageById,
  messagesAround,
  messagesAroundUnread,
} from "@/lib/messages/read";
import { RealtimeProvider } from "@/lib/realtime/provider";
import { countMaps, readDms } from "@/lib/sidebar/read";
import { createClient } from "@/lib/supabase/server";
import { UnreadCountsProvider } from "@/lib/unreads/counts";

// SCR-02 frame with SCR-04 · Channel view (ADR-0011: first render on the server). ChannelView
// (channel_preview, ADR-0004 A12) decides the state first; messages are read under RLS and only
// for members and for the public preview (AC-06), so a non-member's page of a private channel
// never carries them (AC-07, AC-14 (1)).
export default async function ChannelPage({
  params,
  searchParams,
}: PageProps<"/w/[workspaceId]/c/[channelId]">) {
  const { workspaceId, channelId } = await params;
  const query = await searchParams;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/sign-in");
  const userId = auth.user.id;

  let view: ChannelView | null = null;
  if (z.uuid().safeParse(channelId).success) {
    const result = await readChannelView(userId, channelId);
    if (result.ok) view = result.channel;
  }
  // Members, and members or admins previewing a public channel (guests get no view, AC-37).
  const readable = view?.membership === "member" || view?.visibility === "public";
  if (readable) {
    // The link's workspace must be the channel's own (read under RLS, as a member).
    const { data: own } = await supabase
      .from("channel")
      .select("id")
      .eq("id", channelId)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!own) view = null;
  }

  const [profile, role, sidebar, dms] = await Promise.all([
    supabase.from("profile").select("display_name, avatar_color").eq("id", userId).maybeSingle(),
    supabase
      .from("workspace_member")
      .select("role")
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.rpc("sidebar_state", { ws: workspaceId }),
    readDms(supabase, workspaceId),
  ]);
  const channels = (sidebar.data ?? []).map(
    ({ id, name, visibility, mention_count, unread_count }) => ({
      id,
      name,
      visibility,
      mentionCount: mention_count,
      unreadCount: unread_count,
    }),
  );
  // Channels and direct messages count the same way (AC-23, AC-26, AC-45).
  const { unread: unreadCounts, mention: mentionCounts } = countMaps(channels, dms);
  // AC-27 (api.md §4, hld §4.6): a member with unreads opens at the first one, 25 either side of
  // last_read_seq, and the "New messages" line uses this visit's starting value; otherwise the
  // latest page.
  const lastReadSeq =
    view?.membership === "member" && (unreadCounts[channelId] ?? 0) > 0
      ? (view.lastReadSeq ?? 0)
      : null;
  // AC-49: `?at=<messageId>` (from a search result) opens around that message instead of at the
  // first unread or the latest page. A reply's link carries the parent's id (`?at=<parent>&thread=
  // <parent>&reply=<id>`): the list is around the parent and the thread panel marks the reply.
  const target =
    view && readable ? await searchTarget(supabase, workspaceId, channelId, userId, query) : null;
  const around = target
    ? await messagesAround(supabase, workspaceId, channelId, userId, target.seq)
    : null;
  const messages = around
    ? around.messages
    : view && readable
      ? lastReadSeq !== null
        ? await messagesAroundUnread(supabase, workspaceId, channelId, userId, lastReadSeq)
        : await latestMessages(supabase, workspaceId, channelId, userId)
      : [];
  const hasNewer = around
    ? around.hasNewer
    : lastReadSeq !== null && messages.filter((m) => m.seq > lastReadSeq).length >= AROUND_UNREAD;
  const mentions = view && readable ? await unseenMentions(supabase, channelId) : [];
  const canBrowse = role.data?.role === "member" || role.data?.role === "admin";
  const canInvite = role.data?.role === "admin";
  const nav = { workspaceId, channels, dms, activeChannelId: channelId, canBrowse, canInvite };

  return (
    <RealtimeProvider>
      <MentionCountsProvider workspaceId={workspaceId} initial={mentionCounts}>
        <UnreadCountsProvider
          workspaceId={workspaceId}
          viewerId={userId}
          openChannelId={view?.membership === "member" ? channelId : null}
          initial={unreadCounts}
          directIds={dms.map((dm) => dm.id)}
        >
          {/* AC-82: the rail's Home mark follows these live counts. */}
          <HomeUnreadReporter />
          <div className="flex min-h-0 flex-1">
            <ChannelSidebar {...nav} />
            <main className="flex min-w-0 flex-1 flex-col">
              <NarrowChannelMenu {...nav} />
              <ChannelScreen
                // A jump to another message of the open channel (AC-49, a pin or a saved item)
                // starts the screen again at that message.
                key={target ? `${channelId}:${target.id}` : channelId}
                workspaceId={workspaceId}
                channelId={channelId}
                viewer={{
                  id: userId,
                  displayName: profile.data?.display_name ?? "",
                  avatarColor: profile.data?.avatar_color ?? 0,
                  role: role.data?.role ?? "member",
                }}
                initialView={view}
                initialMessages={messages}
                initialMentions={mentions}
                initialLastReadSeq={around ? null : lastReadSeq}
                initialHasNewer={hasNewer}
                initialTarget={
                  target && around
                    ? { id: target.id, mark: target.mark, hasOlder: around.hasOlder }
                    : null
                }
              />
            </main>
          </div>
        </UnreadCountsProvider>
      </MentionCountsProvider>
    </RealtimeProvider>
  );
}

/**
 * The viewer's unseen mentions in this channel, earliest message first (AC-22, AC-23, E-06). Both
 * reads run as the viewer: `message_mention` shows only their own rows (RLS), and deleted
 * messages are left out.
 */
async function unseenMentions(
  supabase: Awaited<ReturnType<typeof createClient>>,
  channelId: string,
) {
  const { data: rows } = await supabase
    .from("message_mention")
    .select("message_id")
    .eq("channel_id", channelId)
    .is("seen_at", null);
  const ids = (rows ?? []).map((row) => row.message_id);
  if (ids.length === 0) return [];
  const { data: messages } = await supabase
    .from("message")
    .select("id, parent_id, seq")
    .in("id", ids)
    .is("deleted_at", null)
    .order("seq", { ascending: true });
  return (messages ?? []).map((m) => ({ id: m.id, parentId: m.parent_id }));
}

/**
 * The message a search result points at (AC-49), if the viewer can still read it here: a top-level
 * message of this channel (read under RLS), not deleted unless it keeps replies. Anything else,
 * including an id that doesn't exist, is ignored and the channel opens as usual.
 */
async function searchTarget(
  supabase: Awaited<ReturnType<typeof createClient>>,
  workspaceId: string,
  channelId: string,
  userId: string,
  query: Record<string, string | string[] | undefined>,
) {
  const at = typeof query.at === "string" ? query.at : null;
  if (!at || !z.uuid().safeParse(at).success) return null;
  const message = await messageById(supabase, workspaceId, at, userId);
  if (!message || message.channelId !== channelId || message.parentId !== null) return null;
  if (message.deleted && message.replyCount === 0) return null;
  // For a reply the parent anchors the list and the reply is the one marked, in its thread.
  const reply = typeof query.reply === "string" && z.uuid().safeParse(query.reply).success;
  return { id: message.id, seq: message.seq, mark: !reply };
}
