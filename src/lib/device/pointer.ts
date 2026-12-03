// ADR-0028 · width decides the layout, the input device decides touch behaviour (MR-7). These are
// the media queries the CSS uses (`max-tablet:`, `touch:`), for code that must decide in JS.

/** Below the `tablet` breakpoint (tokens: bp-tablet 768). */
export const NARROW_QUERY = "(max-width: 767.98px)";
/** Below the `desktop` breakpoint (tokens: bp-desktop 1024): the sidebar is a drawer. */
export const BELOW_DESKTOP_QUERY = "(max-width: 1023.98px)";
/** A touch screen is the main pointer (the `touch:` variant in globals.css). */
export const TOUCH_QUERY = "(pointer: coarse)";

export function matches(query: string): boolean {
  return typeof window !== "undefined" && window.matchMedia(query).matches;
}

/**
 * AC-106 (MR-4): whether Enter sends. With a physical keyboard and pointer, yes (AC-63); on a touch
 * screen Enter makes a new line and the Send button sends. Ctrl/⌘+Enter sends everywhere, for a
 * tablet with a keyboard attached.
 */
export function enterSends({ coarse, ctrlOrMeta }: { coarse: boolean; ctrlOrMeta: boolean }) {
  return ctrlOrMeta || !coarse;
}

const NO_KEYBOARD = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/**
 * AC-112 (ADR-0029) · whether the on-screen keyboard is open: a text field (or editable element)
 * has focus on a touch screen. The tab bar hides then, so it never rides on top of the keyboard.
 */
export function keyboardOpen(
  coarse: boolean,
  focused: { tagName: string; type?: string; isContentEditable?: boolean } | null,
): boolean {
  if (!coarse || !focused) return false;
  if (focused.isContentEditable) return true;
  const tag = focused.tagName.toUpperCase();
  if (tag === "TEXTAREA") return true;
  return tag === "INPUT" && !NO_KEYBOARD.has((focused.type ?? "text").toLowerCase());
}

const TITLES: [segment: string, title: string][] = [
  ["activity", "Activity"],
  ["unreads", "Unreads"],
  ["threads", "Threads"],
  ["saved", "Saved"],
  ["scheduled", "Scheduled"],
  ["search", "Search"],
  ["browse", "Browse channels"],
  ["invite", "Invite people"],
  ["settings", "Settings"],
];

/**
 * AC-103 · the narrow app bar's title for a workspace page; null for a conversation (whose page
 * names it, AppBarTitle) and the workspace home.
 */
export function pageTitle(pathname: string, workspaceId: string): string | null {
  const base = `/w/${workspaceId}/`;
  if (!pathname.startsWith(base)) return null;
  const segment = pathname.slice(base.length).split("/")[0];
  return TITLES.find(([known]) => known === segment)?.[1] ?? null;
}
