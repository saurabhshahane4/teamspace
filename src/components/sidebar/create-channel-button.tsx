"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { CreateChannelDialog } from "./create-channel-dialog";

interface CreateChannelButtonProps {
  workspaceId: string;
  /** "icon": a compact "+"; "button": the empty-state action; "row": the sidebar "Add channels" row. */
  variant: "icon" | "button" | "row";
}

/** Opens SCR-07 (AC-05). Rendered only for members and admins (guests can't create, AC-05). */
export function CreateChannelButton({ workspaceId, variant }: CreateChannelButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {variant === "icon" ? (
        <button
          type="button"
          aria-label="Create a channel"
          onClick={() => setOpen(true)}
          className="flex size-control items-center justify-center rounded-sm text-sidebar-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus"
        >
          <Plus aria-hidden size={16} />
        </button>
      ) : variant === "row" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex h-row w-full items-center gap-150 rounded-md px-200 text-left body text-sidebar-text hover:bg-sidebar-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidebar-focus"
        >
          <Plus aria-hidden size={14} className="shrink-0" />
          Add channels
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="h-control rounded-md bg-accent px-300 body-strong text-on-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          Create a channel
        </button>
      )}
      <CreateChannelDialog workspaceId={workspaceId} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
