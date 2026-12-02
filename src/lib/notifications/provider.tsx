"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { activityHref } from "@/lib/activity/href";
import { plainText } from "@/lib/activity/plain";
import { parseActivityCreated } from "@/lib/contracts/activity";
import { parseDmMessageCreated } from "@/lib/contracts/direct-messages";
import { parseMentionCreated } from "@/lib/contracts/realtime";
import { parseReminderFired } from "@/lib/contracts/timers";
import { mentionIds } from "@/lib/messages/parts";
import { usePresence } from "@/lib/presence/provider";
import { useSupabase, useUserEvents } from "@/lib/realtime/provider";
import { claimNotification } from "./claim";
import {
  decideNotification,
  kindEnabled,
  type NotifyKind,
  type NotifyKinds,
  type NotifyPermission,
} from "./decide";
import { FocusTracker, thisTabFocused } from "./focus";
import { useMutes } from "./mutes";
import {
  dismissPrompt,
  promptDismissed,
  readPref,
  safeStorage,
  shouldPrompt,
  writePref,
} from "./settings";

// AC-52 · browser notifications from open tabs (ADR-0019). The user topic's `mention.created` and
// `dm.message.created` carry ids only; this provider reads the message under RLS, decides with
// `decideNotification`, makes sure only one tab shows it, and calls `new Notification`. Nothing
// here writes except the activity-read call after a click.

const FOCUS_CHANNEL = "teamspace:focus";
const HEARTBEAT_MS = 15_000;
/** Notification body: plain text, cut here. */
const BODY_MAX = 140;

export type EnableResult = "on" | "blocked" | "unsupported";

interface Notifications {
  /** The browser can show notifications at all. */
  supported: boolean;
  permission: NotifyPermission;
  /** The person turned them on in this browser and the browser allows it. */
  enabled: boolean;
  /** The opt-in banner should show (unanswered, not dismissed, the browser can still ask). */
  promptVisible: boolean;
  /** Turns notifications on; asks the browser for permission only here, on a click (AC-52). */
  enable: () => Promise<EnableResult>;
  disable: () => void;
  /** "Not now" on the banner. */
  dismiss: () => void;
}

const NotificationsContext = createContext<Notifications | null>(null);

/** null outside a workspace layout. */
export function useNotifications() {
  return useContext(NotificationsContext);
}

function currentPermission(): NotifyPermission {
  return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}

export function NotificationsProvider({
  userId,
  kinds = null,
  children,
}: {
  userId: string;
  /** Which kinds the person wants (AC-67, Q-S14-4); every kind until the layout knows. */
  kinds?: NotifyKinds | null;
  children: ReactNode;
}) {
  const supabase = useSupabase();
  const router = useRouter();
  const presence = usePresence();
  const mutes = useMutes();
  // Browser-only facts (storage, the permission) are read while rendering once mounted, so the
  // server render and the first client render agree (nothing answered yet); `rerender` follows the
  // person's own changes.
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const pref = mounted ? readPref(safeStorage(), userId) : null;
  const dismissed = mounted ? promptDismissed(safeStorage(), userId) : false;
  const permission: NotifyPermission = mounted ? currentPermission() : "default";

  // Which tab am I, and does another tab of this browser have focus?
  const tabId = useRef("");
  const tracker = useRef(new FocusTracker(HEARTBEAT_MS * 2 + 10_000));
  useEffect(() => {
    tabId.current = crypto.randomUUID();
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(FOCUS_CHANNEL);
    channel.onmessage = (event: MessageEvent<{ tab: string; focused: boolean }>) =>
      tracker.current.report(event.data.tab, event.data.focused, Date.now());
    const tell = () => channel.postMessage({ tab: tabId.current, focused: thisTabFocused() });
    const events = ["focus", "blur", "pagehide"] as const;
    for (const name of events) window.addEventListener(name, tell);
    document.addEventListener("visibilitychange", tell);
    const heartbeat = setInterval(() => thisTabFocused() && tell(), HEARTBEAT_MS);
    tell();
    return () => {
      clearInterval(heartbeat);
      for (const name of events) window.removeEventListener(name, tell);
      document.removeEventListener("visibilitychange", tell);
      channel.postMessage({ tab: tabId.current, focused: false });
      channel.close();
    };
  }, []);

  // The latest facts, read when an event arrives (the handler is registered once).
  const facts = useRef({ presence, mutes, kinds });
  useEffect(() => {
    facts.current = { presence, mutes, kinds };
  });

  const show = useCallback(
    async (event: {
      kind: NotifyKind;
      messageId: string;
      channelId: string;
      authorId?: string;
      /** Slice 19 (AC-94): the reminder that fired; opening it marks that item read. */
      reminderId?: string;
    }) => {
      const decide = (authorId: string) => {
        const now = facts.current;
        return decideNotification({
          optedIn: readPref(safeStorage(), userId) === "on",
          permission: currentPermission(),
          anyTabFocused: thisTabFocused() || tracker.current.otherFocused(Date.now()),
          // AC-54, AC-67: do not disturb, set by hand or by the schedule.
          dndActive: now.presence?.ownDndNow ?? false,
          viewerId: userId,
          authorId,
          kind: event.kind,
          typeEnabled: kindEnabled(now.kinds, event.kind),
          muted: now.mutes?.isMuted(event.channelId) ?? false,
        });
      };
      // Cheap checks first, so nothing is read for a notification that can't show.
      if (!decide(event.authorId ?? "").show) return;

      // The text is read as the signed-in person: no row (removed from a private channel, deleted)
      // means nothing to show (security rule 3, R2-9).
      const { data: message } = await supabase
        .from("message")
        .select("id, body, parent_id, deleted_at, author_id, channel_id")
        .eq("id", event.messageId)
        .maybeSingle();
      if (!message || message.deleted_at) return;
      const [author, channel, people] = await Promise.all([
        supabase.from("profile").select("display_name").eq("id", message.author_id).maybeSingle(),
        supabase
          .from("channel")
          .select("name, kind, workspace_id")
          .eq("id", message.channel_id)
          .maybeSingle(),
        supabase.from("profile").select("id, display_name").in("id", mentionIds(message.body)),
      ]);
      if (!channel.data) return;

      // Focus, do not disturb and the author may have changed while reading.
      if (!decide(message.author_id).show) return;
      if (!(await claimNotification(message.id, tabId.current))) return;

      const who = author.data?.display_name ?? "Someone";
      const title = event.reminderId
        ? `Reminder: ${who}${channel.data.kind === "channel" ? ` in #${channel.data.name}` : ""}`
        : channel.data.kind === "channel"
          ? `${who} in #${channel.data.name}`
          : channel.data.kind === "group_dm"
            ? `${who} in a group conversation`
            : who;
      const names = new Map((people.data ?? []).map((p) => [p.id, p.display_name]));
      const notification = new Notification(title, {
        body: plainText(message.body, names, BODY_MAX) || "Sent an attachment",
        tag: event.reminderId ?? message.id,
      });
      notification.onclick = () => {
        window.focus();
        notification.close();
        // Opening it from a notification counts as opening the activity item.
        void fetch(event.reminderId ? "/api/reminders/read" : "/api/activity/read", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(
            event.reminderId ? { reminderIds: [event.reminderId] } : { messageIds: [message.id] },
          ),
          keepalive: true,
        }).catch(() => {});
        router.push(
          activityHref(channel.data!.workspace_id, {
            channelId: message.channel_id,
            id: message.id,
            parentId: message.parent_id,
          }),
        );
      };
    },
    [supabase, router, userId],
  );

  useUserEvents((event, payload) => {
    if (event === "mention.created") {
      const parsed = parseMentionCreated(payload);
      if (parsed)
        void show({ kind: "mention", messageId: parsed.messageId, channelId: parsed.channelId });
    } else if (event === "activity.created") {
      // AC-67 (Q-S14-5): a reply in a thread the person is in. A reply that also mentions them is
      // the same message as the mention's, and only one tab shows one notification per message.
      const parsed = parseActivityCreated(payload);
      if (parsed)
        void show({ kind: "reply", messageId: parsed.messageId, channelId: parsed.channelId });
    } else if (event === "reminder.fired") {
      // Slice 19 (AC-94): ids only; the message is read under RLS before anything shows.
      const parsed = parseReminderFired(payload);
      if (parsed)
        void show({
          kind: "reminder",
          messageId: parsed.messageId,
          channelId: parsed.channelId,
          reminderId: parsed.reminderId,
        });
    } else if (event === "dm.message.created") {
      const parsed = parseDmMessageCreated(payload);
      if (parsed)
        void show({
          kind: "dm",
          messageId: parsed.messageId,
          channelId: parsed.channelId,
          authorId: parsed.authorId,
        });
    }
  });

  const enable = useCallback(async (): Promise<EnableResult> => {
    if (typeof Notification === "undefined") return "unsupported";
    let result: NotificationPermission = Notification.permission;
    // The browser's own dialog, and only from the click that called this (AC-52).
    if (result === "default") result = await Notification.requestPermission();
    if (result !== "granted") {
      rerender();
      return "blocked";
    }
    writePref(safeStorage(), userId, "on");
    rerender();
    return "on";
  }, [userId]);

  const disable = useCallback(() => {
    writePref(safeStorage(), userId, "off");
    rerender();
  }, [userId]);

  const dismiss = useCallback(() => {
    dismissPrompt(safeStorage(), userId);
    rerender();
  }, [userId]);

  const value = useMemo<Notifications>(
    () => ({
      supported: permission !== "unsupported",
      permission,
      enabled: pref === "on" && permission === "granted",
      promptVisible: mounted && shouldPrompt({ permission, pref, dismissed }),
      enable,
      disable,
      dismiss,
    }),
    [permission, pref, dismissed, mounted, enable, disable, dismiss],
  );
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}
