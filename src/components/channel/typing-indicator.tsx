"use client";

import { useEffect, useState } from "react";
import { typingLabel } from "@/lib/presence/typing";
import { useSupabase } from "@/lib/realtime/provider";

/**
 * SCR-04 typing line (AC-25, handoff §2 TypingIndicator): "Arjun is typing…" or "Several people
 * are typing…" under the message list. It keeps its 20 px height when empty so the composer
 * doesn't move, and is announced politely. Typing events carry ids only; names are read from
 * `profile` under RLS.
 */
export function TypingIndicator({ userIds }: { userIds: readonly string[] }) {
  const supabase = useSupabase();
  const [names, setNames] = useState<Readonly<Record<string, string>>>({});
  const missing = userIds.filter((id) => !(id in names)).join(",");

  useEffect(() => {
    if (!missing) return;
    const ids = missing.split(",");
    let cancelled = false;
    void supabase
      .from("profile")
      .select("id, display_name")
      .in("id", ids)
      .then(({ data }) => {
        if (cancelled) return;
        const found = new Map((data ?? []).map((p) => [p.id, p.display_name]));
        // Unreadable ids are remembered as "" so they're asked for once, and never shown.
        setNames((current) => ({
          ...current,
          ...Object.fromEntries(ids.map((id) => [id, found.get(id) ?? ""])),
        }));
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, missing]);

  const known = userIds.map((id) => names[id]).filter((name): name is string => Boolean(name));
  return (
    <p data-typing aria-live="polite" className="small h-500 truncate px-400 text-ink-muted">
      {typingLabel(known)}
    </p>
  );
}
