"use client";

import { useEffect } from "react";

/**
 * Records the workspace as the last one used (AC-03) once it opens. Best effort: a failure only
 * means the next sign-in lands on the previous workspace. A workspace the user isn't in answers
 * 404 and changes nothing.
 */
export function OpenWorkspace({ workspaceId }: { workspaceId: string }) {
  useEffect(() => {
    void fetch(`/api/workspaces/${workspaceId}/open`, { method: "POST" }).catch(() => undefined);
  }, [workspaceId]);
  return null;
}
