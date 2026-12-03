// AC-101 · the placeholder a link's destination gets while it loads (docs/plans/slice-20.md
// Q-S20-11): a conversation, or one of the list views. Anything else keeps the page as it is.

export type SkeletonKind =
  "conversation" | "activity" | "unreads" | "threads" | "saved" | "search" | "scheduled";

const LISTS = new Set(["activity", "unreads", "threads", "saved", "search", "scheduled"]);

export function skeletonFor(pathname: string): SkeletonKind | null {
  const match = /^\/w\/[^/]+\/([^/]+)(?:\/([^/]+))?\/?$/.exec(pathname);
  if (!match) return null;
  const [, section, rest] = match;
  if (section === "c" && rest) return "conversation";
  if (!rest && LISTS.has(section)) return section as SkeletonKind;
  return null;
}
