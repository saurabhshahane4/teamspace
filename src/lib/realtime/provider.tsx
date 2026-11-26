"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import {
  channelTopic,
  MembershipChanged,
  type MentionCreated,
  MessageCreated,
  MessageDeleted,
  MessageUpdated,
  parseMentionCreated,
  parseReadStateUpdated,
  parseTyping,
  type ReadStateUpdated,
  userTopic,
} from "@/lib/contracts/realtime";
import { getBrowserClient } from "@/lib/supabase/browser";

// ADR-0003: one private Realtime topic per open channel, plus the user's own `user:{id}` topic.
// Events carry ids only (security rule 3); listeners refetch under RLS. After a drop, supabase-js
// rejoins the topic and `onJoined` lets the caller catch up (src/lib/realtime/catch-up.ts).

const RealtimeContext = createContext<ReturnType<typeof getBrowserClient> | null>(null);

export function RealtimeProvider({ children }: { children: ReactNode }) {
  return <RealtimeContext.Provider value={getBrowserClient()}>{children}</RealtimeContext.Provider>;
}

export function useSupabase() {
  const client = useContext(RealtimeContext);
  if (!client) throw new Error("useSupabase must be used inside <RealtimeProvider>");
  return client;
}

export type TopicStatus = "idle" | "joining" | "joined" | "error";

/** Sends a client broadcast on a joined topic; RLS on realtime.messages decides (data-model §7.1). */
export type TopicSend = (event: string, payload: Record<string, unknown>) => void;

/**
 * Topics being left, by name. supabase-js hands out one channel object per topic name, so a new
 * subscription waits until the previous one on the same topic is gone: navigating from a channel
 * hands its topic from the channel screen to the sidebar's unread listener (AC-26).
 */
const leaving = new Map<string, Promise<unknown>>();

/**
 * Subscribes to one private topic while mounted and `enabled`, calling `onEvent` with each
 * broadcast of one of `events`. Returns the subscription status.
 */
function usePrivateTopic(
  topicName: string,
  events: string,
  onEvent: (event: string, payload: unknown) => void,
  enabled: boolean,
  onJoined?: () => void,
  sendRef?: MutableRefObject<TopicSend | null>,
) {
  const supabase = useSupabase();
  const handler = useRef(onEvent);
  const joined = useRef(onJoined);
  // Status per topic, so a re-subscription starts at "joining" without a setState in the effect.
  const [state, setState] = useState<{ topic: string; status: TopicStatus } | null>(null);
  useEffect(() => {
    handler.current = onEvent;
    joined.current = onJoined;
  });

  useEffect(() => {
    if (!enabled) return;
    let topic: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;
    (async () => {
      await leaving.get(topicName);
      if (cancelled) return;
      // Private topics are authorised by the RLS policy on realtime.messages with the user's
      // JWT. Refreshed before every join: membership may have changed since the last one.
      await supabase.realtime.setAuth();
      if (cancelled) return;
      topic = supabase.channel(topicName, { config: { private: true } });
      // `events` is a comma-separated list, so the effect's dependency stays a string.
      for (const event of events.split(","))
        topic.on("broadcast", { event }, ({ payload }) => handler.current(event, payload));
      topic.subscribe((state) => {
        const status: TopicStatus =
          state === "SUBSCRIBED"
            ? "joined"
            : state === "CHANNEL_ERROR" || state === "TIMED_OUT"
              ? "error"
              : "joining";
        if (cancelled) return;
        setState({ topic: topicName, status });
        if (sendRef) {
          const joinedTopic = topic;
          sendRef.current =
            status === "joined" && joinedTopic
              ? (event, payload) =>
                  void joinedTopic.send({ type: "broadcast", event, payload }).catch(() => {})
              : null;
        }
        // Every SUBSCRIBED, first join and rejoin after a drop: the caller catches up.
        if (status === "joined") joined.current?.();
      });
    })();
    return () => {
      cancelled = true;
      setState(null);
      if (sendRef) sendRef.current = null;
      if (topic) {
        const removed: Promise<unknown> = supabase
          .removeChannel(topic)
          .catch(() => {})
          .finally(() => {
            if (leaving.get(topicName) === removed) leaving.delete(topicName);
          });
        leaving.set(topicName, removed);
      }
    };
  }, [supabase, topicName, events, enabled, sendRef]);

  if (!enabled) return "idle";
  return state?.topic === topicName ? state.status : "joining";
}

export interface ChannelHandlers {
  onCreated: (event: MessageCreated) => void;
  onUpdated: (event: MessageUpdated) => void;
  onDeleted: (event: MessageDeleted) => void;
  /** Each time the topic is (re)joined: catch up on what may have been missed (NFR-Reconnect). */
  onJoined?: () => void;
  /** AC-25: another member's `typing` event (`{ userId }` only). */
  onTyping?: (userId: string) => void;
}

/**
 * `channel:{id}` while `enabled` (the caller is a member): `message.created`, `message.updated`,
 * `message.deleted` and the client-sent `typing` (api.md §6). With `sendRef`, the joined topic's
 * send is put there, so the composer can broadcast `typing` (AC-25).
 */
export function useChannelTopic(
  channelId: string,
  handlers: ChannelHandlers,
  enabled = true,
  sendRef?: MutableRefObject<TopicSend | null>,
) {
  return usePrivateTopic(
    channelTopic(channelId),
    "message.created,message.updated,message.deleted,typing",
    (event, payload) => {
      if (event === "typing") {
        const parsed = parseTyping(payload);
        if (parsed) handlers.onTyping?.(parsed.userId);
      } else if (event === "message.created") {
        const parsed = MessageCreated.safeParse(payload);
        if (parsed.success) handlers.onCreated(parsed.data);
      } else if (event === "message.updated") {
        const parsed = MessageUpdated.safeParse(payload);
        if (parsed.success) handlers.onUpdated(parsed.data);
      } else {
        const parsed = MessageDeleted.safeParse(payload);
        if (parsed.success) handlers.onDeleted(parsed.data);
      }
    },
    enabled,
    handlers.onJoined,
    sendRef,
  );
}

/**
 * `message.created` only, on a channel the sidebar lists but the page doesn't show: its unread
 * count rises (AC-26, ADR-0008). `onJoined` runs on every (re)join.
 */
export function useChannelCreated(
  channelId: string,
  onCreated: (event: MessageCreated) => void,
  onJoined?: () => void,
) {
  return usePrivateTopic(
    channelTopic(channelId),
    "message.created",
    (_event, payload) => {
      const parsed = MessageCreated.safeParse(payload);
      if (parsed.success) onCreated(parsed.data);
    },
    true,
    onJoined,
  );
}

/**
 * `user:{id}`: `membership.changed` (AC-14 (5), AC-12), `mention.created` (AC-23) and
 * `read_state.updated` (AC-27) events for the signed-in user.
 */
export function useUserTopic(
  userId: string,
  onMembershipChanged: (event: MembershipChanged) => void,
  onMentionCreated?: (event: MentionCreated) => void,
  onReadStateUpdated?: (event: ReadStateUpdated) => void,
) {
  return usePrivateTopic(
    userTopic(userId),
    "membership.changed,mention.created,read_state.updated",
    (event, payload) => {
      if (event === "mention.created") {
        const parsed = parseMentionCreated(payload);
        if (parsed) onMentionCreated?.(parsed);
        return;
      }
      if (event === "read_state.updated") {
        const parsed = parseReadStateUpdated(payload);
        if (parsed) onReadStateUpdated?.(parsed);
        return;
      }
      const parsed = MembershipChanged.safeParse(payload);
      if (parsed.success) onMembershipChanged(parsed.data);
    },
    true,
  );
}
