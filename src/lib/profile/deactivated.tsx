"use client";

import { createContext, useContext, type ReactNode } from "react";

// AC-71 (docs/plans/slice-14.md Q-S14-6): who in this workspace is deactivated. The layout reads
// `workspace_member_deactivated` under RLS (members and admins see it) once; a name followed by
// "(deactivated)" tells readers why the person no longer answers. Their messages stay attributed
// (AC-15).

const DeactivatedContext = createContext<ReadonlySet<string>>(new Set());

export function DeactivatedProvider({
  ids,
  children,
}: {
  ids: readonly string[];
  children: ReactNode;
}) {
  return <DeactivatedContext.Provider value={new Set(ids)}>{children}</DeactivatedContext.Provider>;
}

export function useIsDeactivated(userId: string | undefined): boolean {
  const ids = useContext(DeactivatedContext);
  return userId !== undefined && ids.has(userId);
}

/** "(deactivated)" after a name, for a person who has lost access; nothing for anyone else. */
export function DeactivatedMark({ userId }: { userId: string }) {
  if (!useIsDeactivated(userId)) return null;
  return (
    <span data-deactivated className="small text-ink-muted">
      (deactivated)
    </span>
  );
}
