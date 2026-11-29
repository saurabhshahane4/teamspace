import type { ChannelKind } from "@/lib/contracts/channels";

// How a conversation is named on screen (docs/screens.md SCR-09, Q-S9-2): a channel is "#name", a
// direct message is the other people's names, with no "#".

/** "#general" for a channel, the people's names for a direct message. */
export function conversationLabel(kind: ChannelKind, name: string): string {
  return kind === "channel" ? `#${name}` : name;
}

/** The title of a conversation from its other participants, in the order given. */
export function dmTitle(others: readonly { id: string; displayName: string }[]): string {
  return others.length === 0 ? "Just you" : others.map((p) => p.displayName).join(", ");
}
