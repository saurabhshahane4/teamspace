import type { ChannelView } from "@/lib/contracts/channels";

// Which SCR-04 state a ChannelView puts the channel page in (docs/screens.md SCR-04, handoff §2
// Composer "disabled-with-reason"). The "not found" state has no ChannelView (404, AC-37).
export type ChannelAccess =
  | { kind: "member" }
  | { kind: "not-member"; reason: string }
  | { kind: "can-join"; reason: string; detail?: string };

export function accessOf(view: ChannelView): ChannelAccess {
  if (view.membership === "member") return { kind: "member" };
  const reason = `You're not a member of #${view.name}`;
  if (!view.canJoin) return { kind: "not-member", reason };
  // AC-14 (6): an admin's join of a private channel is audited, and the UI says so.
  return view.visibility === "private"
    ? { kind: "can-join", reason, detail: "Joining is logged." }
    : { kind: "can-join", reason };
}
