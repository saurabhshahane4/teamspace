"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { BuiltInSection, SidebarSection } from "@/lib/contracts/sidebar";
import { useUserEvents } from "@/lib/realtime/provider";
import { useShortcuts } from "@/lib/shortcuts/provider";
import { getBrowserClient } from "@/lib/supabase/browser";
import { parseSidebarChanged } from "@/lib/contracts/sidebar";
import type { ErrorBody, ErrorCode } from "@/lib/contracts/errors";
import { EMPTY_PERSONAL, type PersonalSidebar } from "./arrange";
import { readPersonalSidebar } from "./personal";

// Slice 17 · the person's sidebar arrangement in the browser (AC-83 to AC-85). One store per person
// and workspace, shared by both copies of the sidebar (wide and narrow) and the header's star
// (StarButton), so they always agree. The server's read is the first paint; afterwards the store
// moves by re-reads under RLS: on `sidebar.changed` (another tab or device, or this one), on
// `membership.changed` (a conversation came or went), and after the topic rejoins. Writes go
// through the API (security rule 1); the store changes first so the sidebar answers at once, and
// a failed write re-reads to undo it.

interface Entry {
  state: PersonalSidebar | null;
  listeners: Set<() => void>;
  reading: Promise<void> | null;
  again: boolean;
}

const entries = new Map<string, Entry>();

function entry(key: string): Entry {
  let found = entries.get(key);
  if (!found) {
    found = { state: null, listeners: new Set(), reading: null, again: false };
    entries.set(key, found);
  }
  return found;
}

function publish(key: string, state: PersonalSidebar) {
  const target = entry(key);
  target.state = state;
  target.listeners.forEach((listener) => listener());
}

/** Re-reads under RLS; a read asked for while one runs makes one more afterwards, not many. */
function refresh(key: string, workspaceId: string): Promise<void> {
  const target = entry(key);
  if (target.reading) {
    target.again = true;
    return target.reading;
  }
  target.reading = (async () => {
    do {
      target.again = false;
      const next = await readPersonalSidebar(getBrowserClient(), workspaceId);
      publish(key, next);
    } while (target.again);
    target.reading = null;
  })();
  return target.reading;
}

export type SidebarWriteResult =
  | { ok: true; /** A created section's id. */ sectionId?: string }
  | { ok: false; code: ErrorCode | "network" };

async function send(path: string, method: string, body?: unknown): Promise<SidebarWriteResult> {
  try {
    const response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 201) {
      const created = (await response.json().catch(() => null)) as { id?: unknown } | null;
      return { ok: true, sectionId: typeof created?.id === "string" ? created.id : undefined };
    }
    if (response.ok) return { ok: true };
    const error = await (response.json() as Promise<ErrorBody>).catch(() => null);
    return { ok: false, code: error?.error.code ?? "internal_error" };
  } catch {
    return { ok: false, code: "network" };
  }
}

export interface PersonalSidebarApi {
  state: PersonalSidebar;
  isStarred: (channelId: string) => boolean;
  setStarred: (channelId: string, starred: boolean) => Promise<SidebarWriteResult>;
  setCollapsed: (section: string, collapsed: boolean) => Promise<SidebarWriteResult>;
  move: (channelId: string, sectionId: string | null) => Promise<SidebarWriteResult>;
  createSection: (name: string) => Promise<SidebarWriteResult>;
  renameSection: (sectionId: string, name: string) => Promise<SidebarWriteResult>;
  deleteSection: (sectionId: string) => Promise<SidebarWriteResult>;
}

/**
 * The person's sidebar arrangement for the current workspace. `initial` is the server's read (the
 * sidebar has it; the header's star doesn't, so it reads once on mount). Null outside a workspace
 * layout.
 */
export function usePersonalSidebar(initial?: PersonalSidebar): PersonalSidebarApi | null {
  const scope = useShortcuts();
  const workspaceId = scope?.workspaceId ?? "";
  const key = scope ? `${scope.userId}:${scope.workspaceId}` : "";

  const subscribe = useCallback(
    (listener: () => void) => {
      const target = entry(key);
      target.listeners.add(listener);
      return () => void target.listeners.delete(listener);
    },
    [key],
  );
  const fallback = initial ?? EMPTY_PERSONAL;
  const state = useSyncExternalStore(
    subscribe,
    () => (key ? (entries.get(key)?.state ?? fallback) : fallback),
    () => fallback,
  );

  // The first copy with the server's read seeds the store; one without it reads.
  useEffect(() => {
    if (!key) return;
    const target = entry(key);
    if (target.state) return;
    if (initial) publish(key, initial);
    else void refresh(key, workspaceId);
    // `initial` is only the first paint (as for mutes): later server renders don't overwrite.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, workspaceId]);

  useUserEvents(
    (event, payload) => {
      if (!key) return;
      if (event === "sidebar.changed") {
        const parsed = parseSidebarChanged(payload);
        if (parsed?.workspaceId === workspaceId) void refresh(key, workspaceId);
      }
      if (event === "membership.changed") void refresh(key, workspaceId);
    },
    () => {
      if (key) void refresh(key, workspaceId);
    },
  );

  return useMemo<PersonalSidebarApi | null>(() => {
    if (!key) return null;
    const current = () => entries.get(key)?.state ?? state;
    // Change the store now, write, and re-read on failure so the sidebar shows the truth again.
    const write = async (
      optimistic: ((s: PersonalSidebar) => PersonalSidebar) | null,
      path: string,
      method: string,
      body?: unknown,
    ) => {
      if (optimistic) publish(key, optimistic(current()));
      const result = await send(path, method, body);
      if (!result.ok || !optimistic) void refresh(key, workspaceId);
      return result;
    };
    return {
      state,
      isStarred: (channelId) => state.stars.includes(channelId),
      setStarred: (channelId, starred) =>
        write(
          (s) => ({
            ...s,
            stars: starred
              ? [...s.stars.filter((id) => id !== channelId), channelId]
              : s.stars.filter((id) => id !== channelId),
          }),
          `/api/channels/${channelId}/star`,
          starred ? "PUT" : "DELETE",
        ),
      setCollapsed: (section, collapsed) =>
        write(
          (s) =>
            isBuiltIn(section)
              ? {
                  ...s,
                  collapsed: collapsed
                    ? [...s.collapsed.filter((c) => c !== section), section]
                    : s.collapsed.filter((c) => c !== section),
                }
              : {
                  ...s,
                  sections: s.sections.map((x) => (x.id === section ? { ...x, collapsed } : x)),
                },
          `/api/workspaces/${workspaceId}/sidebar-collapsed`,
          "PUT",
          { section, collapsed },
        ),
      move: (channelId, sectionId) =>
        write(
          (s) => {
            const placements = { ...s.placements };
            if (sectionId) placements[channelId] = sectionId;
            else delete placements[channelId];
            return { ...s, placements };
          },
          `/api/channels/${channelId}/section`,
          "PUT",
          { sectionId },
        ),
      // Creating, renaming and deleting wait for the server (new ids, name rules), then re-read.
      createSection: (name) =>
        write(null, `/api/workspaces/${workspaceId}/sidebar-sections`, "POST", { name }),
      renameSection: (sectionId, name) =>
        write(null, `/api/sidebar-sections/${sectionId}`, "PATCH", { name }),
      deleteSection: (sectionId) =>
        write(
          (s) => ({
            ...s,
            sections: s.sections.filter((x: SidebarSection) => x.id !== sectionId),
            placements: Object.fromEntries(
              Object.entries(s.placements).filter(([, placed]) => placed !== sectionId),
            ),
          }),
          `/api/sidebar-sections/${sectionId}`,
          "DELETE",
        ),
    };
  }, [key, state, workspaceId]);
}

const isBuiltIn = (section: string): section is BuiltInSection =>
  section === "starred" || section === "channels" || section === "dms";
