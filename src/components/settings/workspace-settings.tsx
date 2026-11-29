"use client";

import { useRouter } from "next/navigation";
import { sendJson, TextSetting } from "@/components/settings/autosave";

/**
 * SCR-15 · Workspace (AC-70): the name, saved on blur or Enter. The database sends
 * `workspace.renamed` on the workspace topic, so everyone's header and sidebar read the new name
 * (PresenceProvider refreshes the page); the admin's own is refreshed here too.
 */
export function WorkspaceSettings({ workspaceId, name }: { workspaceId: string; name: string }) {
  const router = useRouter();
  return (
    <TextSetting
      label="Workspace name"
      name="workspaceName"
      initial={name}
      maxLength={80}
      hint="Everyone in the workspace sees the new name straight away."
      save={async (value) => {
        const result = await sendJson<{ name: string }>("PATCH", `/api/workspaces/${workspaceId}`, {
          name: value,
        });
        if (!result.ok) return result;
        router.refresh();
        return { ok: true, stored: result.data?.name ?? value };
      }}
    />
  );
}
