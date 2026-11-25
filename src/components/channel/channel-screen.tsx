"use client";

import { Lock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { accessOf } from "@/lib/channels/access";
import { ChannelView } from "@/lib/contracts/channels";
import type { ErrorBody } from "@/lib/contracts/errors";
import type { Message } from "@/lib/contracts/messages";
import type { MembershipChanged, MessageCreated } from "@/lib/contracts/realtime";
import { latestMessages, messageById } from "@/lib/messages/read";
import { useChannelTopic, useSupabase, useUserTopic } from "@/lib/realtime/provider";
import { Composer, DisabledComposer } from "./composer";
import { merge, MessageList, type Row } from "./message-list";

interface ChannelScreenProps {
  workspaceId: string;
  channelId: string;
  viewer: Message["author"];
  /** null: the SCR-04 "Not found" state (AC-37). */
  initialView: ChannelView | null;
  /** Only for members; empty otherwise, so a non-member's DOM never holds messages (AC-07). */
  initialMessages: Message[];
}

/**
 * SCR-04 · Channel view. The state follows `ChannelView` (ADR-0004 A12): member, non-member of a
 * private channel, admin not joined, or not found. `membership.changed` on `user:{id}` moves
 * between them without a reload (AC-14 (5)); messages are always refetched under RLS.
 */
export function ChannelScreen(props: ChannelScreenProps) {
  const { workspaceId, channelId, viewer, initialView, initialMessages } = props;
  const supabase = useSupabase();
  const router = useRouter();
  const [view, setView] = useState<ChannelView | null>(initialView);
  const [rows, setRows] = useState<Row[]>(initialMessages);
  const [draft, setDraft] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const access = view ? accessOf(view) : null;
  const isMember = access?.kind === "member";

  const upsert = useCallback((message: Message) => {
    setRows((current) => merge(current, message));
  }, []);

  /** Loads the latest page under RLS; retries once if the new membership isn't visible yet. */
  const loadMessages = useCallback(async () => {
    let messages = await latestMessages(supabase, workspaceId, channelId, viewer.id);
    if (messages.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      messages = await latestMessages(supabase, workspaceId, channelId, viewer.id);
    }
    setRows(messages);
  }, [supabase, workspaceId, channelId, viewer.id]);

  /** Re-reads ChannelView and switches state; hides messages when no longer a member. */
  const refreshView = useCallback(async () => {
    const response = await fetch(`/api/channels/${channelId}`, { cache: "no-store" });
    let next: ChannelView | null = null;
    if (response.ok) next = ChannelView.parse(await response.json());
    else if (response.status !== 404) return view;
    setView(next);
    if (next?.membership !== "member") setRows([]);
    return next;
  }, [channelId, view]);

  const live = useChannelTopic(
    channelId,
    async (event: MessageCreated) => {
      if (event.parentId !== null) return; // replies belong to threads (Slice 5)
      const message = await messageById(supabase, workspaceId, event.messageId, viewer.id);
      if (message) upsert(message);
    },
    isMember,
  );

  const userLive = useUserTopic(viewer.id, async (event: MembershipChanged) => {
    if (event.channelId === channelId) {
      const next = await refreshView();
      if (next?.membership === "member") await loadMessages();
    }
    router.refresh(); // the sidebar's channel list (AC-12)
  });

  async function join() {
    setJoining(true);
    setJoinError(null);
    try {
      const response = await fetch(`/api/channels/${channelId}/join`, { method: "POST" });
      if (response.ok) {
        setView(ChannelView.parse(await response.json()));
        await loadMessages();
        router.refresh();
      } else {
        setJoinError("Couldn't join the channel. Try again.");
      }
    } catch {
      setJoinError("Couldn't join the channel. Try again.");
    } finally {
      setJoining(false);
    }
  }

  async function send(body: string) {
    const clientMsgId = crypto.randomUUID();
    const optimistic: Row = {
      id: `pending:${clientMsgId}`,
      channelId,
      parentId: null,
      author: viewer,
      body,
      seq: Number.MAX_SAFE_INTEGER,
      changeSeq: 0,
      createdAt: new Date().toISOString(),
      editedAt: null,
      deleted: false,
      replyCount: 0,
      lastReplyAt: null,
      mentions: [],
      clientMsgId,
      status: "sending",
    };
    setDraft("");
    setRows((current) => [...current, optimistic]);

    let failed = true;
    try {
      const response = await fetch(`/api/channels/${channelId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body, clientMsgId }),
      });
      if (response.ok) {
        upsert((await response.json()) as Message);
        failed = false;
      } else {
        const error = await (response.json() as Promise<ErrorBody>).catch(() => null);
        if (error?.error.code === "not_a_member" || error?.error.code === "channel_not_found") {
          // ADR-0004: keep the unsent text, refetch the channel, show the reason (AC-14 (1)).
          setRows((current) => current.filter((row) => row.id !== optimistic.id));
          setDraft((current) => current || body);
          await refreshView();
          return;
        }
      }
    } catch {
      // Network failure: shown as "Not sent" below. Retry arrives in Slice 2.
    }
    if (failed)
      setRows((current) =>
        current.map((row) => (row.id === optimistic.id ? { ...row, status: "failed" } : row)),
      );
  }

  return (
    <div data-user-realtime={userLive} className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-header items-center justify-between gap-300 border-b border-ink-muted px-400">
        {view ? (
          <div className="flex min-w-0 items-center gap-100">
            {view.visibility === "private" && (
              <span role="img" aria-label="Private channel" className="text-ink-muted">
                <Lock aria-hidden size={16} />
              </span>
            )}
            <h1 className="title truncate">#{view.name}</h1>
          </div>
        ) : (
          <span />
        )}
        <SignOutButton />
      </header>

      {!view || !access ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-300 p-600 text-center">
          <h1 className="title">This channel doesn&apos;t exist or you can&apos;t see it</h1>
          <Link
            href="/"
            className="body-strong text-link underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            Go to workspace home
          </Link>
        </div>
      ) : (
        <>
          {isMember ? (
            <MessageList channelName={view.name} rows={rows} live={live} />
          ) : (
            <div className="flex-1" aria-hidden />
          )}
          <div className="border-t border-ink-muted p-400">
            {access.kind === "member" ? (
              <Composer channelName={view.name} value={draft} onChange={setDraft} onSend={send} />
            ) : (
              <DisabledComposer access={access} joining={joining} error={joinError} onJoin={join} />
            )}
          </div>
        </>
      )}
    </div>
  );
}
