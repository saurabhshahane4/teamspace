"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { parseDndChanged } from "@/lib/contracts/activity";
import { parseStatusChanged, type UserStatus } from "@/lib/contracts/profile";
import { type PresenceStatus, workspaceTopic } from "@/lib/contracts/realtime";
import type { DndState } from "@/lib/notifications/decide";
import { browserTimeZone } from "@/lib/profile/time";
import { isScheduledDnd, type DndSchedule } from "@/lib/settings/schedule";
import { getBrowserClient } from "@/lib/supabase/browser";
import { createOwnStatus, type OwnStatus } from "./idle";
import { presenceOf, summarisePresence, type PresenceLook, type PresenceSummary } from "./summary";

// AC-24 · ADR-0008, ADR-0014: Realtime Presence on the private topic workspace:{id}. Each tab
// tracks { userId, status } from its idle timer and SCR-10's choice; nothing is stored. RLS on
// realtime.messages lets workspace members (guests included) listen and track (data-model §7.1).

export interface PresenceViewer {
  id: string;
  displayName: string;
  avatarColor: number;
}

interface PresenceValue {
  viewer: PresenceViewer;
  /** online / away, or `none` while this tab's presence connection is down. */
  statusOf: (userId: string) => PresenceLook;
  /** SCR-10's segmented control. */
  chosen: PresenceStatus;
  choose: (status: PresenceStatus) => void;
  /** AC-54: is this person in do not disturb right now (for anyone whose profile the viewer can read)? */
  dndOf: (userId: string) => boolean;
  /** The viewer's own manual do-not-disturb, while in force; null when off (the schedule isn't included). */
  ownDnd: DndState | null;
  /** Manual or scheduled (AC-67): browser notifications stop while this is true. */
  ownDndNow: boolean;
  /** Sets the viewer's do not disturb through `PUT /api/me/dnd` (`until` null: until turned off); false on failure. */
  setDnd: (until: string | null) => Promise<boolean>;
  /** Turns it off through `DELETE /api/me/dnd`; false on failure. */
  clearDnd: () => Promise<boolean>;
  /** AC-58: this person's status while it is in force (for anyone whose profile the viewer can read). */
  customStatusOf: (userId: string) => UserStatus | null;
  /** The viewer's own status, while in force. */
  ownStatus: UserStatus | null;
  /** Sets the viewer's status through `PUT /api/me/status`; false on failure. */
  setStatus: (status: UserStatus) => Promise<boolean>;
  /** Clears it through `DELETE /api/me/status`; false on failure. */
  clearStatus: () => Promise<boolean>;
}

const PresenceContext = createContext<PresenceValue | null>(null);

/** null outside a workspace (or in tests rendering a component alone): avatars show no dot. */
export function usePresence() {
  return useContext(PresenceContext);
}

const INPUT_EVENTS = ["keydown", "pointerdown", "pointermove", "wheel", "focusin"] as const;

export function PresenceProvider({
  workspaceId,
  viewer,
  children,
}: {
  workspaceId: string;
  viewer: PresenceViewer;
  children: ReactNode;
}) {
  const router = useRouter();
  const [summary, setSummary] = useState<PresenceSummary>(() => new Map());
  const [connected, setConnected] = useState(false);
  const [chosen, setChosen] = useState<PresenceStatus>("online");
  // AC-54: who is in do not disturb (user id → end, null = until turned off), read under RLS, so a
  // person appears only when the viewer may read their profile; `now` moves when one of them ends.
  const [dnd, setDnd] = useState<ReadonlyMap<string, string | null>>(() => new Map());
  // AC-67: schedules (user id → days and window, and the zone they are read in), read under RLS too.
  const [schedules, setSchedules] = useState<
    ReadonlyMap<string, { schedule: DndSchedule; zone: string | null }>
  >(() => new Map());
  const [now, setNow] = useState(() => Date.now());
  const refreshDnd = useRef<() => Promise<void>>(async () => {});
  // AC-58: custom statuses (user id → status), read under RLS like the DND rows, so a person
  // appears only when the viewer may read their profile; `now` moves when one of them ends.
  const [statuses, setStatuses] = useState<ReadonlyMap<string, UserStatus>>(() => new Map());
  const refreshStatuses = useRef<() => Promise<void>>(async () => {});
  const own = useRef<OwnStatus | null>(null);
  const track = useRef<(status: PresenceStatus) => void>(() => {});

  useEffect(() => {
    const supabase = getBrowserClient();
    let topic: ReturnType<typeof supabase.channel> | null = null;
    let joined = false;
    let cancelled = false;
    const status = createOwnStatus((next) => track.current(next));
    own.current = status;
    track.current = (next) => {
      if (topic && joined) void topic.track({ userId: viewer.id, status: next });
    };

    const onInput = () => status.input();
    for (const event of INPUT_EVENTS) window.addEventListener(event, onInput, { passive: true });
    window.addEventListener("focus", onInput);

    (async () => {
      await supabase.realtime.setAuth();
      if (cancelled) return;
      topic = supabase.channel(workspaceTopic(workspaceId), {
        config: { private: true, presence: { key: viewer.id } },
      });
      const current = topic;
      current.on("presence", { event: "sync" }, () =>
        setSummary(summarisePresence(current.presenceState())),
      );
      // AC-54: `dnd.changed` carries a user id only; the rows are read again under RLS.
      current.on("broadcast", { event: "dnd.changed" }, ({ payload }) => {
        if (parseDndChanged(payload)) void refreshDnd.current();
      });
      // AC-70: `workspace.renamed` carries the workspace id only; the layout reads the name again.
      current.on("broadcast", { event: "workspace.renamed" }, () => router.refresh());
      // AC-58: `status.changed` carries a user id only; the rows are read again under RLS.
      current.on("broadcast", { event: "status.changed" }, ({ payload }) => {
        if (parseStatusChanged(payload)) void refreshStatuses.current();
      });
      current.subscribe((state) => {
        if (cancelled) return;
        joined = state === "SUBSCRIBED";
        setConnected(joined);
        // Every (re)join tracks again: the server forgets this tab when the socket drops.
        if (joined) {
          void current.track({ userId: viewer.id, status: status.status() });
          void refreshDnd.current(); // events may have been missed while it was down
          void refreshStatuses.current();
        }
      });
    })();

    return () => {
      cancelled = true;
      status.stop();
      own.current = null;
      track.current = () => {};
      for (const event of INPUT_EVENTS) window.removeEventListener(event, onInput);
      window.removeEventListener("focus", onInput);
      if (topic) void supabase.removeChannel(topic).catch(() => {});
    };
  }, [workspaceId, viewer.id, router]);

  useEffect(() => {
    const supabase = getBrowserClient();
    let latest = 0;
    refreshDnd.current = async () => {
      const request = ++latest;
      const [{ data, error }, scheduled] = await Promise.all([
        supabase.from("do_not_disturb").select("user_id, until"),
        supabase
          .from("dnd_schedule")
          .select(
            "user_id, enabled, days, start_minute, end_minute, profile!dnd_schedule_user_id_fkey(time_zone)",
          ),
      ]);
      if (error || request !== latest) return;
      setDnd(new Map((data ?? []).map((row) => [row.user_id, row.until])));
      setSchedules(
        new Map(
          (scheduled.data ?? []).map((row) => [
            row.user_id,
            {
              schedule: {
                enabled: row.enabled,
                days: row.days,
                startMinute: row.start_minute,
                endMinute: row.end_minute,
              },
              zone: row.profile?.time_zone ?? null,
            },
          ]),
        ),
      );
      setNow(Date.now());
    };
    void refreshDnd.current();
    return () => {
      latest = Number.MAX_SAFE_INTEGER;
      refreshDnd.current = async () => {};
    };
  }, [workspaceId, viewer.id]);

  useEffect(() => {
    const supabase = getBrowserClient();
    let latest = 0;
    refreshStatuses.current = async () => {
      const request = ++latest;
      const { data, error } = await supabase
        .from("user_status")
        .select("user_id, emoji, text, clear_at");
      if (error || request !== latest) return;
      setStatuses(
        new Map(
          (data ?? []).map((row) => [
            row.user_id,
            { emoji: row.emoji, text: row.text, clearAt: row.clear_at },
          ]),
        ),
      );
      setNow(Date.now());
    };
    void refreshStatuses.current();
    return () => {
      latest = Number.MAX_SAFE_INTEGER;
      refreshStatuses.current = async () => {};
    };
  }, [workspaceId, viewer.id]);

  // A status leaves by itself when its time comes: wake up at the earliest end still ahead.
  useEffect(() => {
    const ends = [...statuses.values()]
      .map((status) => (status.clearAt === null ? NaN : Date.parse(status.clearAt)))
      .filter((at) => at > Date.now());
    if (ends.length === 0) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(...ends) - Date.now() + 250);
    return () => clearTimeout(timer);
  }, [statuses, now]);

  // The mark leaves by itself when a do not disturb ends: wake up at the earliest end still ahead.
  useEffect(() => {
    const ends = [...dnd.values()]
      .filter((until): until is string => until !== null)
      .map((until) => Date.parse(until))
      .filter((at) => at > Date.now());
    if (ends.length === 0) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(...ends) - Date.now() + 250);
    return () => clearTimeout(timer);
  }, [dnd, now]);

  // A scheduled window starts and ends on the minute: look again every minute while one exists.
  useEffect(() => {
    if (schedules.size === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [schedules]);

  const manualDndOf = useCallback(
    (userId: string) => {
      if (!dnd.has(userId)) return false;
      const until = dnd.get(userId);
      return until === null || until === undefined || Date.parse(until) > now;
    },
    [dnd, now],
  );
  // The moon on an avatar: a manual do not disturb, or the person's schedule right now (AC-54, AC-67).
  const dndOf = useCallback(
    (userId: string) => {
      if (manualDndOf(userId)) return true;
      const entry = schedules.get(userId);
      if (!entry) return false;
      const zone = entry.zone ?? (userId === viewer.id ? browserTimeZone() : null);
      return isScheduledDnd(entry.schedule, zone, new Date(now));
    },
    [manualDndOf, schedules, now, viewer.id],
  );

  // The viewer's own change is applied here as soon as the API says yes (a read racing the
  // `dnd.changed` event's own read could otherwise answer with the older row); the re-read after
  // it settles whatever else changed.
  const request = useCallback(
    async (init: RequestInit, apply: (current: Map<string, string | null>) => void) => {
      try {
        const response = await fetch("/api/me/dnd", {
          ...init,
          headers: { "content-type": "application/json" },
        });
        if (!response.ok) return false;
        setDnd((current) => {
          const next = new Map(current);
          apply(next);
          return next;
        });
        setNow(Date.now());
        void refreshDnd.current();
        return true;
      } catch {
        return false;
      }
    },
    [],
  );
  const setOwnDnd = useCallback(
    (until: string | null) =>
      request({ method: "PUT", body: JSON.stringify({ until }) }, (map) =>
        map.set(viewer.id, until),
      ),
    [request, viewer.id],
  );
  const clearOwnDnd = useCallback(
    () => request({ method: "DELETE" }, (map) => map.delete(viewer.id)),
    [request, viewer.id],
  );

  const customStatusOf = useCallback(
    (userId: string) => {
      const status = statuses.get(userId);
      if (!status) return null;
      return status.clearAt === null || Date.parse(status.clearAt) > now ? status : null;
    },
    [statuses, now],
  );

  // As DND: the viewer's own change is applied as soon as the API says yes, then re-read.
  const sendStatus = useCallback(
    async (init: RequestInit, apply: (current: Map<string, UserStatus>) => void) => {
      try {
        const response = await fetch("/api/me/status", {
          ...init,
          headers: { "content-type": "application/json" },
        });
        if (!response.ok) return false;
        setStatuses((current) => {
          const next = new Map(current);
          apply(next);
          return next;
        });
        setNow(Date.now());
        void refreshStatuses.current();
        return true;
      } catch {
        return false;
      }
    },
    [],
  );
  const setOwnStatus = useCallback(
    (status: UserStatus) =>
      sendStatus(
        {
          method: "PUT",
          body: JSON.stringify({
            emoji: status.emoji,
            text: status.text,
            clearAt: status.clearAt,
          }),
        },
        (map) => map.set(viewer.id, status),
      ),
    [sendStatus, viewer.id],
  );
  const clearOwnStatus = useCallback(
    () => sendStatus({ method: "DELETE" }, (map) => map.delete(viewer.id)),
    [sendStatus, viewer.id],
  );

  const choose = useCallback((status: PresenceStatus) => {
    own.current?.choose(status);
    setChosen(status);
  }, []);

  const statusOf = useCallback(
    (userId: string) => presenceOf(summary, userId, connected),
    [summary, connected],
  );

  const ownDnd = useMemo<DndState | null>(
    () => (manualDndOf(viewer.id) ? { until: dnd.get(viewer.id) ?? null } : null),
    [manualDndOf, dnd, viewer.id],
  );
  const ownDndNow = dndOf(viewer.id);
  const ownStatus = useMemo(() => customStatusOf(viewer.id), [customStatusOf, viewer.id]);
  const value = useMemo(
    () => ({
      viewer,
      statusOf,
      chosen,
      choose,
      dndOf,
      ownDnd,
      ownDndNow,
      setDnd: setOwnDnd,
      clearDnd: clearOwnDnd,
      customStatusOf,
      ownStatus,
      setStatus: setOwnStatus,
      clearStatus: clearOwnStatus,
    }),
    [
      viewer,
      statusOf,
      chosen,
      choose,
      dndOf,
      ownDnd,
      ownDndNow,
      setOwnDnd,
      clearOwnDnd,
      customStatusOf,
      ownStatus,
      setOwnStatus,
      clearOwnStatus,
    ],
  );

  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>;
}
