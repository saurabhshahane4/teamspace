"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { parseMuteChanged } from "@/lib/contracts/activity";
import { useSupabase, useUserEvents } from "@/lib/realtime/provider";

// AC-53 · which channels and conversations the person muted. The first set comes from the server
// (`channel_mute` under RLS); afterwards `mute.changed` on the person's own topic, a rejoin and the
// person's own changes re-read it, so every tab agrees. Writes go through the API (rule 1).

interface Mutes {
  isMuted: (channelId: string) => boolean;
  /** Mutes or unmutes through `PUT` / `DELETE /api/channels/:id/mute`; false when it failed. */
  setMuted: (channelId: string, muted: boolean) => Promise<boolean>;
}

const MutesContext = createContext<Mutes | null>(null);

/** null outside a workspace layout (tests rendering a component alone): nothing is muted. */
export function useMutes() {
  return useContext(MutesContext);
}

export function MuteProvider({ initial, children }: { initial: string[]; children: ReactNode }) {
  const supabase = useSupabase();
  const [muted, setMutedSet] = useState<ReadonlySet<string>>(() => new Set(initial));
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    const { data, error } = await supabase.from("channel_mute").select("channel_id");
    if (error || request !== latest.current) return;
    setMutedSet(new Set((data ?? []).map((row) => row.channel_id)));
  }, [supabase]);

  useUserEvents(
    (event, payload) => {
      if (event === "mute.changed" && parseMuteChanged(payload)) void refresh();
      // Leaving a channel or being removed from it clears its mute in the database.
      if (event === "membership.changed") void refresh();
    },
    () => void refresh(),
  );

  // `initial` is only the first paint: a server re-render (router.refresh) can carry a set read
  // before a later change, so afterwards the set moves by events and re-reads, never by `initial`.

  const setMuted = useCallback(
    async (channelId: string, next: boolean) => {
      try {
        const response = await fetch(`/api/channels/${channelId}/mute`, {
          method: next ? "PUT" : "DELETE",
        });
        if (!response.ok) return false;
        setMutedSet((current) => {
          const copy = new Set(current);
          if (next) copy.add(channelId);
          else copy.delete(channelId);
          return copy;
        });
        void refresh();
        return true;
      } catch {
        return false;
      }
    },
    [refresh],
  );

  const value = useMemo<Mutes>(
    () => ({ isMuted: (channelId) => muted.has(channelId), setMuted }),
    [muted, setMuted],
  );
  return <MutesContext.Provider value={value}>{children}</MutesContext.Provider>;
}
