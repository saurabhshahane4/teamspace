"use client";

import { Hash, Lock, Pencil, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { createdLine, introActions, introTitle } from "@/lib/channels/intro";
import type { ChannelView } from "@/lib/contracts/channels";
import type { WorkspaceRole } from "@/lib/contracts/messages";
import { useReaderZone } from "@/lib/profile/reader-zone";
import { useSupabase } from "@/lib/realtime/provider";
import { Avatar } from "./message-list";

const BUTTON =
  "small flex h-control-sm items-center gap-100 rounded-md border border-ink-muted px-200 body-strong text-ink hover:bg-ink-muted/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus";

/**
 * AC-98 · the top of a conversation once its first message is loaded (SCR-04, SCR-09). A channel:
 * "This is the very beginning of #name" (a lock when private), its topic, "Created by … on …" (the
 * channel row and the creator's profile, read under RLS; left out when unreadable), and "Add people"
 * / "Edit topic" for people allowed to (the SCR-06 rules). A direct message: its people's faces and
 * names.
 */
export function ConversationIntro({
  view,
  viewer,
  onAddPeople,
  onEditTopic,
}: {
  view: ChannelView;
  viewer: { id: string; role: WorkspaceRole };
  /** Opens SCR-06 on Members; absent where the viewer can't open SCR-06. */
  onAddPeople?: () => void;
  /** Opens SCR-06 on Settings. */
  onEditTopic?: () => void;
}) {
  const zone = useReaderZone();
  const created = useCreated(view.kind === "channel" ? view.id : null);
  const actions = introActions(view, viewer.role);
  const title = introTitle(view, viewer.id);

  if (view.kind !== "channel") {
    const people = view.participants ?? [];
    const others = people.filter((person) => person.id !== viewer.id);
    return (
      <div data-conversation-intro className="flex flex-col gap-200 px-400 pt-600 pb-200">
        <span aria-hidden className="flex gap-100">
          {(others.length > 0 ? others : people).slice(0, 8).map((person) => (
            <Avatar
              key={person.id}
              name={person.displayName}
              color={person.avatarColor}
              person={person.id}
            />
          ))}
        </span>
        <p data-intro-title className="title-lg">
          {title}
        </p>
      </div>
    );
  }

  return (
    <div data-conversation-intro className="flex flex-col gap-200 px-400 pt-600 pb-200">
      <span
        aria-hidden
        className="flex size-1200 items-center justify-center rounded-lg bg-ink-muted/15 text-ink-muted"
      >
        {view.visibility === "private" ? <Lock size={24} /> : <Hash size={24} />}
      </span>
      <p data-intro-title className="title-lg flex items-center gap-100">
        {view.visibility === "private" && <span className="sr-only">Private channel. </span>}
        {title}
      </p>
      {view.topic && <p className="body text-ink">{view.topic}</p>}
      {created && (
        <p className="small text-ink-muted" data-created>
          {createdLine(created.creator, created.at, zone)}
        </p>
      )}
      {((actions.addPeople && onAddPeople) || (actions.editTopic && onEditTopic)) && (
        <div className="flex flex-wrap gap-200 pt-100">
          {actions.addPeople && onAddPeople && (
            <button type="button" aria-haspopup="dialog" onClick={onAddPeople} className={BUTTON}>
              <UserPlus aria-hidden size={14} />
              Add people
            </button>
          )}
          {actions.editTopic && onEditTopic && (
            <button type="button" aria-haspopup="dialog" onClick={onEditTopic} className={BUTTON}>
              <Pencil aria-hidden size={14} />
              Edit topic
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** The channel's creation time and its creator's name, as the viewer (RLS). */
function useCreated(channelId: string | null) {
  const supabase = useSupabase();
  const [created, setCreated] = useState<{ at: string; creator: string | null } | null>(null);
  useEffect(() => {
    if (!channelId) return;
    let current = true;
    void supabase
      .from("channel")
      .select("created_at, creator:profile!channel_created_by_fkey(display_name)")
      .eq("id", channelId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!current || error || !data?.created_at) return;
        setCreated({ at: data.created_at, creator: data.creator?.display_name || null });
      });
    return () => {
      current = false;
    };
  }, [supabase, channelId]);
  return created;
}
