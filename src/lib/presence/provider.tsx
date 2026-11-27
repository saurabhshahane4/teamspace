"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { type PresenceStatus, workspaceTopic } from "@/lib/contracts/realtime";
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
      current.subscribe((state) => {
        if (cancelled) return;
        joined = state === "SUBSCRIBED";
        setConnected(joined);
        // Every (re)join tracks again: the server forgets this tab when the socket drops.
        if (joined) void current.track({ userId: viewer.id, status: status.status() });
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

  const choose = useCallback((status: PresenceStatus) => {
    own.current?.choose(status);
    setChosen(status);
  }, []);

  const statusOf = useCallback(
    (userId: string) => presenceOf(summary, userId, connected),
    [summary, connected],
  );

  return (
    <PresenceContext.Provider value={{ viewer, statusOf, chosen, choose }}>
      {children}
    </PresenceContext.Provider>
  );
}
