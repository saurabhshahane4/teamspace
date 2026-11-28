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
import { parseDndChanged } from "@/lib/contracts/activity";
import { type PresenceStatus, workspaceTopic } from "@/lib/contracts/realtime";
import type { DndState } from "@/lib/notifications/decide";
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
  /** The viewer's own do-not-disturb, while in force; null when off. */
  ownDnd: DndState | null;
  /** Sets the viewer's do not disturb through `PUT /api/me/dnd` (`until` null: until turned off); false on failure. */
  setDnd: (until: string | null) => Promise<boolean>;
  /** Turns it off through `DELETE /api/me/dnd`; false on failure. */
  clearDnd: () => Promise<boolean>;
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
  const [summary, setSummary] = useState<PresenceSummary>(() => new Map());
  const [connected, setConnected] = useState(false);
  const [chosen, setChosen] = useState<PresenceStatus>("online");
  // AC-54: who is in do not disturb (user id → end, null = until turned off), read under RLS, so a
  // person appears only when the viewer may read their profile; `now` moves when one of them ends.
  const [dnd, setDnd] = useState<ReadonlyMap<string, string | null>>(() => new Map());
  const [now, setNow] = useState(() => Date.now());
  const refreshDnd = useRef<() => Promise<void>>(async () => {});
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
      current.subscribe((state) => {
        if (cancelled) return;
        joined = state === "SUBSCRIBED";
        setConnected(joined);
        // Every (re)join tracks again: the server forgets this tab when the socket drops.
        if (joined) {
          void current.track({ userId: viewer.id, status: status.status() });
          void refreshDnd.current(); // events may have been missed while it was down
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
  }, [workspaceId, viewer.id]);

  useEffect(() => {
    const supabase = getBrowserClient();
    let latest = 0;
    refreshDnd.current = async () => {
      const request = ++latest;
      const { data, error } = await supabase.from("do_not_disturb").select("user_id, until");
      if (error || request !== latest) return;
      setDnd(new Map((data ?? []).map((row) => [row.user_id, row.until])));
      setNow(Date.now());
    };
    void refreshDnd.current();
    return () => {
      latest = Number.MAX_SAFE_INTEGER;
      refreshDnd.current = async () => {};
    };
  }, [workspaceId, viewer.id]);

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

  const dndOf = useCallback(
    (userId: string) => {
      if (!dnd.has(userId)) return false;
      const until = dnd.get(userId);
      return until === null || until === undefined || Date.parse(until) > now;
    },
    [dnd, now],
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

  const choose = useCallback((status: PresenceStatus) => {
    own.current?.choose(status);
    setChosen(status);
  }, []);

  const statusOf = useCallback(
    (userId: string) => presenceOf(summary, userId, connected),
    [summary, connected],
  );

  const ownDnd = useMemo<DndState | null>(
    () => (dndOf(viewer.id) ? { until: dnd.get(viewer.id) ?? null } : null),
    [dndOf, dnd, viewer.id],
  );
  const value = useMemo(
    () => ({
      viewer,
      statusOf,
      chosen,
      choose,
      dndOf,
      ownDnd,
      setDnd: setOwnDnd,
      clearDnd: clearOwnDnd,
    }),
    [viewer, statusOf, chosen, choose, dndOf, ownDnd, setOwnDnd, clearOwnDnd],
  );

  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>;
}
