"use client";

import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { channelTopic, MessageCreated } from "@/lib/contracts/realtime";
import { getBrowserClient } from "@/lib/supabase/browser";

// ADR-0003: one private Realtime topic per open channel. Events carry ids only (security rule 3);
// listeners refetch under RLS. Catch-up after a reconnect arrives in Slice 2.

const RealtimeContext = createContext<ReturnType<typeof getBrowserClient> | null>(null);

export function RealtimeProvider({ children }: { children: ReactNode }) {
  return <RealtimeContext.Provider value={getBrowserClient()}>{children}</RealtimeContext.Provider>;
}

export function useSupabase() {
  const client = useContext(RealtimeContext);
  if (!client) throw new Error("useSupabase must be used inside <RealtimeProvider>");
  return client;
}

/** Subscribes to `channel:{id}` while mounted and calls `onMessageCreated` for each event. */
export function useChannelTopic(
  channelId: string,
  onMessageCreated: (event: MessageCreated) => void,
) {
  const supabase = useSupabase();
  const handler = useRef(onMessageCreated);
  useEffect(() => {
    handler.current = onMessageCreated;
  });

  useEffect(() => {
    let topic: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;
    (async () => {
      // Private topics are authorised by the RLS policy on realtime.messages with the user's JWT.
      await supabase.realtime.setAuth();
      if (cancelled) return;
      topic = supabase
        .channel(channelTopic(channelId), { config: { private: true } })
        .on("broadcast", { event: "message.created" }, ({ payload }) => {
          const event = MessageCreated.safeParse(payload);
          if (event.success) handler.current(event.data);
        })
        .subscribe();
    })();
    return () => {
      cancelled = true;
      if (topic) void supabase.removeChannel(topic);
    };
  }, [supabase, channelId]);
}
