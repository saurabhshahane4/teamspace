"use client";

import { Star } from "lucide-react";
import { useToast } from "@/components/toast/toast-provider";
import { usePersonalSidebar } from "@/lib/sidebar/store";

/**
 * AC-84 · the conversation header's star: a toggle (aria-pressed) that stars or unstars the open
 * channel or conversation for the viewer only. It shares the sidebar's store, so the row moves to
 * Starred at once, in every tab (`sidebar.changed`). Rendered for members and participants only;
 * nothing outside a workspace layout.
 */
export function StarButton({ channelId }: { channelId: string }) {
  const sidebar = usePersonalSidebar();
  const toast = useToast();
  if (!sidebar) return null;
  const starred = sidebar.isStarred(channelId);
  /** AC-100: "Starred" / "Unstarred" with Undo; a failure is an error toast. */
  async function star(on: boolean, undo = false) {
    const result = await sidebar!.setStarred(channelId, on);
    if (!result.ok)
      toast.show({
        id: `star:${channelId}`,
        message: "Couldn't change the star. Try again.",
        tone: "error",
      });
    else if (!undo)
      toast.show({
        id: `star:${channelId}`,
        message: on ? "Starred" : "Unstarred",
        action: { label: "Undo", run: () => void star(!on, true) },
      });
  }
  return (
    <>
      <button
        type="button"
        aria-label={starred ? "Unstar" : "Star"}
        aria-pressed={starred}
        data-starred={starred || undefined}
        onClick={() => void star(!starred)}
        className="small flex h-control items-center gap-100 rounded-md px-200 text-ink-muted hover:text-ink aria-pressed:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      >
        <Star aria-hidden size={16} fill={starred ? "currentColor" : "none"} />
      </button>
    </>
  );
}
