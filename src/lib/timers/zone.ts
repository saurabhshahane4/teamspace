"use client";

import { useEffect, useState } from "react";
import { usePresence } from "@/lib/presence/provider";
import { browserTimeZone } from "@/lib/profile/time";
import { useSupabase } from "@/lib/realtime/provider";

// AC-59, AC-93, AC-94 · "their time zone": the zone on the person's profile, read once per page
// under RLS (their own row); the browser's until it's known or when none is saved.

const cache = new Map<string, Promise<string | null>>();

export function useViewerTimeZone(): string {
  const supabase = useSupabase();
  const viewerId = usePresence()?.viewer.id ?? null;
  const [zone, setZone] = useState<string | null>(null);

  useEffect(() => {
    if (!viewerId) return;
    let cancelled = false;
    let pending = cache.get(viewerId);
    if (!pending) {
      pending = Promise.resolve(
        supabase.from("profile").select("time_zone").eq("id", viewerId).maybeSingle(),
      ).then(
        ({ data }) => data?.time_zone ?? null,
        () => null,
      );
      cache.set(viewerId, pending);
    }
    void pending.then((value) => {
      if (!cancelled) setZone(value);
    });
    return () => {
      cancelled = true;
    };
  }, [supabase, viewerId]);

  return zone ?? browserTimeZone() ?? "UTC";
}
