"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useUserEvents } from "@/lib/realtime/provider";

/** How often an open, visible tab asks whether its access still stands (Q-S14-7: under a minute). */
export const HEARTBEAT_MS = 30_000;

/** The workspace layout reads `access.changed` of the person's own topic through this. */
function parseAccessChanged(payload: unknown): { workspaceId: string } | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { workspaceId } = payload as Record<string, unknown>;
  return typeof workspaceId === "string" ? { workspaceId } : null;
}

/**
 * AC-71 (Q-S14-7, Q-S14-11): keeps an open workspace tab honest about access.
 *
 * - `access.changed` on the person's own topic (ids only) re-reads the layout at once, so a
 *   deactivation shows its notice, and a reactivation brings the workspace back.
 * - A heartbeat every 30 seconds while the tab is visible (and when it becomes visible) calls
 *   `POST /api/workspaces/:id/heartbeat`. It records "last active" and answers 403
 *   `member_deactivated` once access was turned off, which re-reads the layout. This is the
 *   backstop for a dropped event, so a tab is never more than about 30 seconds behind.
 *
 * Renders nothing.
 */
export function AccessWatch({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();

  useUserEvents((event, payload) => {
    if (event !== "access.changed") return;
    if (parseAccessChanged(payload)?.workspaceId === workspaceId) router.refresh();
  });

  useEffect(() => {
    let stopped = false;
    async function beat() {
      if (stopped || document.visibilityState === "hidden") return;
      try {
        const response = await fetch(`/api/workspaces/${workspaceId}/heartbeat`, {
          method: "POST",
        });
        if (!response.ok && response.status !== 401 && !stopped) router.refresh();
        if (response.status === 401) router.replace("/sign-in");
      } catch {
        // Offline: the next beat tries again.
      }
    }
    void beat();
    const timer = setInterval(() => void beat(), HEARTBEAT_MS);
    const onVisible = () => void beat();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [workspaceId, router]);

  return null;
}
