"use client";

import { createContext, useContext, type ReactNode } from "react";

// AC-66 (docs/plans/slice-14.md Q-S14-3): which people have a picture. The workspace layout reads
// `id, avatar_updated_at` of the profiles the viewer can see (RLS: AC-09) once; `Avatar` shows
// the picture for a person in the map and initials for everyone else, so no avatar asks the server
// for a picture that isn't there. The version busts the browser's cache when a picture changes.

const AvatarsContext = createContext<Readonly<Record<string, number>>>({});

export function AvatarsProvider({
  versions,
  children,
}: {
  /** user id → version (the time the picture was set, in milliseconds). */
  versions: Readonly<Record<string, number>>;
  children: ReactNode;
}) {
  return <AvatarsContext.Provider value={versions}>{children}</AvatarsContext.Provider>;
}

/** The URL of a person's picture, or null when they have none (or outside a workspace layout). */
export function useAvatarUrl(userId: string | undefined): string | null {
  const versions = useContext(AvatarsContext);
  if (!userId) return null;
  const version = versions[userId];
  return version === undefined ? null : `/api/avatars/${userId}?v=${version}`;
}
