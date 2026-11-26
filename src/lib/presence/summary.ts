import { parsePresenceState, type PresenceStatus } from "@/lib/contracts/realtime";

// AC-24 · ADR-0008, ADR-0014: every signed-in tab tracks { userId, status } on workspace:{id}.
// A person is online when any of their tabs is; away when all are, or when there's no entry.

/** What an avatar shows: `none` only while the viewer's own connection is down (J-12 X3). */
export type PresenceLook = PresenceStatus | "none";

/** Status by user id, from Realtime's `presenceState()`. */
export type PresenceSummary = ReadonlyMap<string, PresenceStatus>;

export function summarisePresence(state: Record<string, readonly unknown[]>): PresenceSummary {
  const summary = new Map<string, PresenceStatus>();
  for (const entries of Object.values(state)) {
    for (const entry of entries) {
      const parsed = parsePresenceState(entry);
      if (!parsed) continue;
      if (parsed.status === "online" || !summary.has(parsed.userId))
        summary.set(parsed.userId, parsed.status);
    }
  }
  return summary;
}

export function presenceOf(
  summary: PresenceSummary,
  userId: string,
  connected: boolean,
): PresenceLook {
  if (!connected) return "none";
  return summary.get(userId) ?? "away";
}
