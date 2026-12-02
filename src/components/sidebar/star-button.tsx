"use client";

import { Star } from "lucide-react";
import { useState } from "react";
import { usePersonalSidebar } from "@/lib/sidebar/store";

/**
 * AC-84 · the conversation header's star: a toggle (aria-pressed) that stars or unstars the open
 * channel or conversation for the viewer only. It shares the sidebar's store, so the row moves to
 * Starred at once, in every tab (`sidebar.changed`). Rendered for members and participants only;
 * nothing outside a workspace layout.
 */
export function StarButton({ channelId }: { channelId: string }) {
  const sidebar = usePersonalSidebar();
  const [failed, setFailed] = useState(false);
  if (!sidebar) return null;
  const starred = sidebar.isStarred(channelId);
  return (
    <>
      {failed && (
        <span role="alert" className="small text-danger">
          Couldn&apos;t change the star. Try again.
        </span>
      )}
      <button
        type="button"
        aria-label={starred ? "Unstar" : "Star"}
        aria-pressed={starred}
        data-starred={starred || undefined}
        onClick={async () => {
          setFailed(false);
          const result = await sidebar.setStarred(channelId, !starred);
          if (!result.ok) setFailed(true);
        }}
        className="small flex h-control items-center gap-100 rounded-md px-200 text-ink-muted hover:text-ink aria-pressed:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      >
        <Star aria-hidden size={16} fill={starred ? "currentColor" : "none"} />
      </button>
    </>
  );
}
