"use client";

import { ChevronDown, Hash, Lock, User, Users } from "lucide-react";
import { useEffect, useState } from "react";
import type { ChannelView } from "@/lib/contracts/channels";
import { useSupabase } from "@/lib/realtime/provider";
import { formatUnread } from "@/lib/unreads";
import { ProfileButton } from "@/components/profile/profile-card";
import { Avatar } from "./message-list";

/** At most this many faces in the header (AC-81). */
const FACES = 3;

interface Face {
  id: string;
  displayName: string;
  avatarColor: number;
}

/**
 * AC-81 · the conversation header's left side, in one row. A channel: the name (a lock when
 * private) as a button that opens its details (SCR-06), the topic (shortened; in full on hover or
 * focus), and up to 3 member avatars with the member count (also opening SCR-06). A direct message:
 * its participants' avatars and names, and for a group the "n people" button. The pinned count
 * (AC-60), Mute (AC-53) and the avatar menu stay on the right, in ChannelScreen.
 */
export function ConversationIdentity({
  view,
  viewerId,
  onOpenDetails,
  onOpenParticipants,
}: {
  view: ChannelView;
  viewerId: string;
  /** SCR-06; absent when the viewer can't see members (a private channel they aren't in). */
  onOpenDetails?: () => void;
  onOpenParticipants: () => void;
}) {
  if (view.kind !== "channel") {
    const people = view.participants ?? [];
    // The other people first; the viewer's own face only in a conversation with themselves.
    const others = people.filter((p) => p.id !== viewerId);
    const faces = (others.length > 0 ? others : people).slice(0, FACES);
    return (
      <div className="flex min-w-0 items-center gap-200 overflow-x-clip">
        <span
          role="img"
          aria-label={view.kind === "dm" ? "Direct message" : "Group conversation"}
          className="text-ink-muted"
        >
          {view.kind === "dm" ? <User aria-hidden size={16} /> : <Users aria-hidden size={16} />}
        </span>
        {faces.length > 0 && <FaceStack faces={faces} presence={view.kind === "dm"} />}
        {view.kind === "dm" && others.length === 1 ? (
          // AC-99: in a one-to-one, the name is the person: hover card and profile card.
          <h1 className="title flex min-w-0">
            <ProfileButton userId={others[0].id} name={view.name} />
          </h1>
        ) : (
          <h1 className="title truncate">{view.name}</h1>
        )}
        {view.kind === "group_dm" && view.participants && (
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={onOpenParticipants}
            className="small shrink-0 rounded-sm text-ink-muted underline-offset-2 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          >
            {view.participants.length} people
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 items-center gap-300 overflow-x-clip">
      <div className="flex min-w-0 items-center gap-100">
        <span
          role="img"
          aria-label={view.visibility === "private" ? "Private channel" : "Public channel"}
          className="text-ink-muted"
        >
          {view.visibility === "private" ? (
            <Lock aria-hidden size={16} />
          ) : (
            <Hash aria-hidden size={16} />
          )}
        </span>
        <h1 className="title min-w-0 truncate">
          {onOpenDetails ? (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={onOpenDetails}
              data-channel-details
              className="flex max-w-full items-center gap-050 rounded-md px-050 hover:bg-ink-muted/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
            >
              <span className="truncate">#{view.name}</span>
              <ChevronDown aria-hidden size={16} className="shrink-0 text-ink-muted" />
            </button>
          ) : (
            `#${view.name}`
          )}
        </h1>
      </div>
      {/* AC-11: topic and member count; a private channel's non-member gets neither. */}
      {view.topic && <Topic topic={view.topic} onOpen={onOpenDetails} />}
      {view.memberCount !== undefined && onOpenDetails && (
        <MembersButton view={view} onOpen={onOpenDetails} />
      )}
    </div>
  );
}

/**
 * The topic, one line and shortened; hovering or focusing it lays the whole topic over the header
 * (the same element, so the text is on the page once). It opens SCR-06 like the name.
 */
function Topic({ topic, onOpen }: { topic: string; onOpen?: () => void }) {
  return (
    <div className="relative hidden h-control min-w-0 flex-1 tablet:block">
      <button
        type="button"
        onClick={onOpen}
        disabled={!onOpen}
        aria-label={`Topic: ${topic}`}
        data-topic
        className="small absolute inset-x-0 top-1/2 z-20 -translate-y-1/2 truncate rounded-md px-100 py-050 text-left text-ink-muted hover:whitespace-normal hover:bg-surface hover:text-ink hover:shadow-menu focus-visible:whitespace-normal focus-visible:bg-surface focus-visible:text-ink focus-visible:shadow-menu focus-visible:outline-2 focus-visible:outline-focus"
      >
        <span aria-hidden>{topic}</span>
      </button>
    </div>
  );
}

/** Up to 3 member avatars and "n members"; pending join requests as a badge (AC-33). */
function MembersButton({ view, onOpen }: { view: ChannelView; onOpen: () => void }) {
  const faces = useMemberFaces(view.id, view.memberCount ?? 0);
  const count = view.memberCount ?? 0;
  const label = `${count} ${count === 1 ? "member" : "members"}`;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onOpen}
      data-members-button
      className="small flex shrink-0 items-center gap-100 rounded-md px-100 py-050 text-ink-muted hover:bg-ink-muted/10 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
    >
      {faces.length > 0 && <FaceStack faces={faces} />}
      {view.pendingRequests ? (
        // Accessible name "n members, m join requests"; the badge shows m.
        <>
          <span aria-hidden>{label}</span>
          <span
            aria-hidden
            data-pending-requests={view.pendingRequests}
            className="rounded-pill bg-badge-bg px-150 small text-badge-text"
          >
            {formatUnread(view.pendingRequests)}
          </span>
          <span className="sr-only">
            {`${label}, ${view.pendingRequests} join ${view.pendingRequests === 1 ? "request" : "requests"}`}
          </span>
        </>
      ) : (
        <span>{label}</span>
      )}
    </button>
  );
}

/** Overlapping small avatars; decorative (the names or count are said beside them). */
function FaceStack({ faces, presence = false }: { faces: Face[]; presence?: boolean }) {
  return (
    <span aria-hidden data-face-stack className="flex shrink-0 -space-x-200 max-tablet:hidden">
      {faces.map((face) => (
        <span key={face.id} className="flex scale-75 rounded-md ring-2 ring-surface">
          <Avatar
            name={face.displayName}
            color={face.avatarColor}
            person={face.id}
            userId={presence ? face.id : undefined}
          />
        </span>
      ))}
    </span>
  );
}

/**
 * The first 3 members to join, read under RLS (as the members dialog reads them); re-read when the
 * count changes. Nothing on an error: the count still shows.
 */
function useMemberFaces(channelId: string, count: number): Face[] {
  const supabase = useSupabase();
  const [faces, setFaces] = useState<Face[]>([]);
  useEffect(() => {
    let current = true;
    void supabase
      .from("channel_member")
      .select("user_id, profile!channel_member_user_id_fkey(display_name, avatar_color)")
      .eq("channel_id", channelId)
      .order("joined_at", { ascending: true })
      .limit(FACES)
      .then(({ data, error }) => {
        if (!current || error) return;
        setFaces(
          (data ?? []).map((row) => ({
            id: row.user_id,
            displayName: row.profile?.display_name ?? "",
            avatarColor: row.profile?.avatar_color ?? 0,
          })),
        );
      });
    return () => {
      current = false;
    };
  }, [supabase, channelId, count]);
  return faces;
}
