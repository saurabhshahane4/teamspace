// AC-64 · how a system line reads (docs/plans/slice-13.md Q-S13-14). The line is stored as data
// (who, what, the new topic); the sentence is written here, in the client, and shown as plain
// text: never as HTML, and the topic is never interpreted (security rule 7).

export interface SystemInfo {
  event: "topic_changed";
  /** The new topic; null or empty when it was cleared. */
  topic: string | null;
}

/** "Priya set the topic to “Budgets”" or "Priya cleared the topic". */
export function systemLine(authorName: string, system: SystemInfo): string {
  const who = authorName || "Someone";
  switch (system.event) {
    case "topic_changed":
      return system.topic
        ? `${who} set the topic to “${system.topic}”`
        : `${who} cleared the topic`;
  }
}
