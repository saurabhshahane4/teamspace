"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { parseSavedChanged, SAVED_LIMIT } from "@/lib/contracts/pins";
import { useSupabase, useUserEvents } from "@/lib/realtime/provider";

// AC-61 · the viewer's saved messages for the whole workspace layout (docs/plans/slice-13.md
// Q-S13-13, Q-S13-20, Q-S13-21): the ids, read under RLS, so a message the viewer can no longer read
// is simply not in them. They are read again on `saved.changed` (another tab, or this one), when
// access changes (`membership.changed`), on every (re)join of the user topic and when the tab
// regains focus. The Saved page uses `version` to re-read its list.

type Outcome = "ok" | "limit" | "failed";

interface SavedValue {
  ids: ReadonlySet<string>;
  /** Bumped each time the ids were read again. */
  version: number;
  /** Saves or removes one message; resolves how it went. */
  set: (messageId: string, saved: boolean) => Promise<Outcome>;
}

const SavedContext = createContext<SavedValue | null>(null);

/** null outside a SavedProvider. */
export function useSaved() {
  return useContext(SavedContext);
}

export function SavedProvider({ children }: { children: ReactNode }) {
  const supabase = useSupabase();
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set());
  const [version, setVersion] = useState(0);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    const { data, error } = await supabase
      .from("saved_message")
      .select("message_id")
      .order("created_at", { ascending: false })
      .limit(SAVED_LIMIT);
    if (error || request !== latest.current) return;
    setIds(new Set((data ?? []).map((row) => row.message_id)));
    setVersion((current) => current + 1);
  }, [supabase]);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  useUserEvents(
    (event, payload) => {
      if (event === "saved.changed" && parseSavedChanged(payload)) void refresh();
      if (event === "membership.changed") void refresh();
    },
    () => void refresh(),
  );

  const set = useCallback(
    async (messageId: string, saved: boolean): Promise<Outcome> => {
      const apply = (on: boolean) =>
        setIds((current) => {
          const next = new Set(current);
          if (on) next.add(messageId);
          else next.delete(messageId);
          return next;
        });
      apply(saved);
      try {
        const response = await fetch(`/api/messages/${messageId}/saved`, {
          method: saved ? "PUT" : "DELETE",
        });
        if (response.ok) {
          void refresh();
          return "ok";
        }
        apply(!saved);
        return response.status === 409 ? "limit" : "failed";
      } catch {
        apply(!saved);
        return "failed";
      }
    },
    [refresh],
  );

  const value = useMemo(() => ({ ids, version, set }), [ids, version, set]);
  return <SavedContext.Provider value={value}>{children}</SavedContext.Provider>;
}
