"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import {
  channelTopic,
  type JoinRequestCreated,
  type JoinRequestDecided,
  MembershipChanged,
  type MentionCreated,
  MessageCreated,
  MessageDeleted,
  MessageUpdated,
  parseJoinRequestCreated,
  parseJoinRequestDecided,
  parseMentionCreated,
  parseReadStateUpdated,
  parseTyping,
  type ReadStateUpdated,
  TYPING_EVENT,
  typingTopic,
  userTopic,
} from "@/lib/contracts/realtime";
import {
  type DmMessageCreated,
  parseDmMessageCreated,
  parseParticipantsChanged,
  type ParticipantsChanged,
} from "@/lib/contracts/direct-messages";
import { parsePinChanged, type PinChanged } from "@/lib/contracts/pins";
import { parseReactionChanged, type ReactionChanged } from "@/lib/contracts/reactions";
import { getBrowserClient } from "@/lib/supabase/browser";

// ADR-0003: one private Realtime topic per open channel, plus the user's own `user:{id}` topic.
// ADR-0015: the open channel's typing has its own topic, `typing:{id}`, the only one besides
// presence that clients send on.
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
  /** Someone asked to join the channel (AC-33): re-read the count and the Requests list. */
  onJoinRequestCreated?: (event: JoinRequestCreated) => void;
  /** A reaction on one of the channel's messages changed (AC-46): read that message's reactions. */
  onReactionChanged?: (event: ReactionChanged) => void;
  /** Someone joined or left this direct message (AC-43): re-read the conversation. */
  onParticipantsChanged?: (event: ParticipantsChanged) => void;
  /** A message was pinned or unpinned, or its pin went with it (AC-60): re-read the pins. */
  onPinChanged?: (event: PinChanged) => void;
}

/**
 * `channel:{id}` while `enabled` (the caller is a member): `message.created`, `message.updated`,
 * `message.deleted`, `reaction.changed`, `participants.changed` (direct messages),
 * `pin.changed` and `join_request.created` (api.md §6). Clients only
 * listen here; database triggers send.
 */
export function useChannelTopic(channelId: string, handlers: ChannelHandlers, enabled = true) {
  return usePrivateTopic(
    channelTopic(channelId),
    "message.created,message.updated,message.deleted,join_request.created,reaction.changed,participants.changed,pin.changed",
    (event, payload) => {
      if (event === "pin.changed") {
        const parsed = parsePinChanged(payload);
        if (parsed) handlers.onPinChanged?.(parsed);
      } else if (event === "reaction.changed") {
        const parsed = parseReactionChanged(payload);
        if (parsed) handlers.onReactionChanged?.(parsed);
      } else if (event === "participants.changed") {
        const parsed = parseParticipantsChanged(payload);
        if (parsed) handlers.onParticipantsChanged?.(parsed);
      } else if (event === "join_request.created") {
        const parsed = parseJoinRequestCreated(payload);
        if (parsed) handlers.onJoinRequestCreated?.(parsed);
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
  );
}

/**
 * `typing:{id}` while `enabled` (the caller is a member): other members' `typing` events
 * (`{ userId }` only) go to `onTyping`, and the joined topic's send is put in `sendRef` so the
 * composer can broadcast its own (AC-25, ADR-0015).
 */
export function useTypingTopic(
  channelId: string,
  onTyping: (userId: string) => void,
  enabled: boolean,
  sendRef: MutableRefObject<TopicSend | null>,
) {
  return usePrivateTopic(
    typingTopic(channelId),
    TYPING_EVENT,
    (_event, payload) => {
      const parsed = parseTyping(payload);
      if (parsed) onTyping(parsed.userId);
    },
    enabled,
    undefined,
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

type UserEventHandler = (event: string, payload: unknown) => void;

interface UserEvents {
  /** Registers a handler for every event of the user's topic; returns the way to remove it. */
  subscribe: (handler: UserEventHandler) => () => void;
  /** Registers a callback for each (re)join of the topic; returns the way to remove it. */
  onJoined: (callback: () => void) => () => void;
  status: TopicStatus;
}

const UserEventsContext = createContext<UserEvents | null>(null);

/** Everything the user's own topic carries (data-model §7.2). */
const USER_EVENTS =
  "membership.changed,mention.created,read_state.updated,join_request.decided,dm.message.created,activity.created,activity.read,mute.changed,saved.changed,access.changed,sidebar.changed,thread.changed" +
  // Slice 19 (AC-93, AC-94)
  ",reminder.fired,timers.changed";

/**
 * The one subscription to `user:{id}` for a whole workspace layout (ADR-0019, Q-S11-19).
 * supabase-js keeps one channel object per topic name, so a second subscriber would break the
 * first; the channel screen (`useUserTopic`), the Activity count, mutes and notifications register
 * handlers here instead. Renders a hidden marker with the status, which the e2e tests wait for.
 */
export function UserEventsProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const handlers = useRef(new Set<UserEventHandler>());
  const joinedCallbacks = useRef(new Set<() => void>());
  const status = usePrivateTopic(
    userTopic(userId),
    USER_EVENTS,
    (event, payload) => handlers.current.forEach((handler) => handler(event, payload)),
    true,
    () => joinedCallbacks.current.forEach((callback) => callback()),
  );
  const value = useMemo<UserEvents>(
    () => ({
      status,
      subscribe: (handler) => {
        handlers.current.add(handler);
        return () => void handlers.current.delete(handler);
      },
      onJoined: (callback) => {
        joinedCallbacks.current.add(callback);
        return () => void joinedCallbacks.current.delete(callback);
      },
    }),
    [status],
  );
  return (
    <UserEventsContext.Provider value={value}>
      {children}
      <span hidden data-user-events={status} />
    </UserEventsContext.Provider>
  );
}

/**
 * Listens to every event of the user's topic through the layout's subscription, while mounted.
 * `onJoined` runs after each (re)join, when events may have been missed. Nothing outside a
 * `UserEventsProvider`.
 */
export function useUserEvents(onEvent: UserEventHandler, onJoined?: () => void) {
  const hub = useContext(UserEventsContext);
  const latest = useRef({ onEvent, onJoined });
  useEffect(() => {
    latest.current = { onEvent, onJoined };
  });
  useEffect(() => {
    if (!hub) return;
    const stopEvents = hub.subscribe((event, payload) => latest.current.onEvent(event, payload));
    const stopJoined = hub.onJoined(() => latest.current.onJoined?.());
    return () => {
      stopEvents();
      stopJoined();
    };
  }, [hub]);
  return hub?.status ?? "idle";
}

/**
 * `user:{id}`: `membership.changed` (AC-14 (5), AC-12), `mention.created` (AC-23),
 * `read_state.updated` (AC-27), `join_request.decided` (AC-33) and `dm.message.created` (Q-S9-20,
 * a new message in one of their direct messages) events for the signed-in user.
 */
export function useUserTopic(
  userId: string,
  onMembershipChanged: (event: MembershipChanged) => void,
  onMentionCreated?: (event: MentionCreated) => void,
  onReadStateUpdated?: (event: ReadStateUpdated) => void,
  onJoinRequestDecided?: (event: JoinRequestDecided) => void,
  onDmMessageCreated?: (event: DmMessageCreated) => void,
) {
  const hub = useContext(UserEventsContext);
  const dispatch: UserEventHandler = (event, payload) => {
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
    if (event === "dm.message.created") {
      const parsed = parseDmMessageCreated(payload);
      if (parsed) onDmMessageCreated?.(parsed);
      return;
    }
    if (event === "join_request.decided") {
      const parsed = parseJoinRequestDecided(payload);
      if (parsed) onJoinRequestDecided?.(parsed);
      return;
    }
    if (event !== "membership.changed") return; // the layout's other consumers own the rest
    const parsed = MembershipChanged.safeParse(payload);
    if (parsed.success) onMembershipChanged(parsed.data);
  };
  // Inside a workspace layout the one shared subscription carries the events; alone (tests, other
  // trees) the hook joins the topic itself.
  const own = usePrivateTopic(
    userTopic(userId),
    "membership.changed,mention.created,read_state.updated,join_request.decided,dm.message.created",
    dispatch,
    hub === null,
  );
  const status = useUserEvents(dispatch);
  return hub ? status : own;
}
