"use client";

import { usePresence } from "@/lib/presence/provider";

/**
 * AC-58: the person's status emoji, after their name, for anyone who can read their profile (the
 * rows are read under RLS). The text is its accessible name and tooltip, so the meaning never rests
 * on the emoji alone. Nothing outside a PresenceProvider, or when no status is in force.
 */
export function StatusMark({ userId }: { userId: string }) {
  const status = usePresence()?.customStatusOf(userId);
  if (!status) return null;
  return (
    <span
      role="img"
      aria-label={`Status: ${status.text || status.emoji}`}
      title={status.text || undefined}
      data-status
      className="small shrink-0"
    >
      {status.emoji}
    </span>
  );
}
