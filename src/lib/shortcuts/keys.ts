// AC-63 · keyboard shortcuts (docs/plans/slice-8.md Q-S8-9, Q-S8-10, Q-S8-11, Q-S8-17).
// `matchShortcut` says which of the global shortcuts a key press is; the composer's ↑ is handled
// by the composer itself (it depends on the field being empty) but is listed here for `?`.

export type GlobalShortcut =
  "switcher" | "settings" | "sidebar-next" | "sidebar-previous" | "list" | "mark-read";

/** The parts of a keyboard event the matcher needs, so it can be tested without a DOM. */
export interface KeyInfo {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
  target: { tagName: string; isContentEditable: boolean } | null;
}

/** True for text fields and editable elements, where a single key is text, not a shortcut. */
export function isTypingTarget(target: KeyInfo["target"]): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName.toUpperCase());
}

/**
 * The global shortcut a key press is, or null. Modified shortcuts (Ctrl/⌘+K, Alt+↑/↓) work from
 * anywhere; `?` never fires while typing; Esc only when nothing else used it (a dialog, the
 * mention menu or the inline editor prevents its default).
 */
export function matchShortcut(event: KeyInfo): GlobalShortcut | null {
  if (event.isComposing) return null;
  const { key, ctrlKey, metaKey, altKey, shiftKey } = event;

  if (key.toLowerCase() === "k" && (ctrlKey || metaKey) && !altKey && !shiftKey) return "switcher";

  // AC-65: Ctrl/⌘+, opens Settings from anywhere, text fields included (it is a modified key).
  if (key === "," && (ctrlKey || metaKey) && !altKey && !shiftKey) return "settings";

  if ((key === "ArrowDown" || key === "ArrowUp") && altKey && !ctrlKey && !metaKey && !shiftKey)
    return key === "ArrowDown" ? "sidebar-next" : "sidebar-previous";

  if (key === "?" && !ctrlKey && !metaKey && !altKey)
    return isTypingTarget(event.target) ? null : "list";

  if (key === "Escape" && !ctrlKey && !metaKey && !altKey && !shiftKey && !event.defaultPrevented)
    return "mark-read";

  return null;
}

export interface ShortcutEntry {
  id:
    | "switcher"
    | "settings"
    | "edit-last"
    | "mark-read"
    | "sidebar"
    | "list"
    // Slice 19 (AC-91): the composer's formatting shortcuts.
    | "bold"
    | "italic"
    | "strike";
  /** What it does, as the `?` list says it. */
  label: string;
  keys: string[];
  /** The keys on a Mac, where they differ. */
  macKeys?: string[];
}

/** Every shortcut, for the `?` list (AC-63). */
export const SHORTCUTS: readonly ShortcutEntry[] = [
  { id: "switcher", label: "Open the quick switcher", keys: ["Ctrl", "K"], macKeys: ["⌘", "K"] },
  { id: "settings", label: "Open Settings", keys: ["Ctrl", ","], macKeys: ["⌘", ","] },
  { id: "edit-last", label: "Edit your last message (in an empty composer)", keys: ["↑"] },
  { id: "mark-read", label: "Mark the conversation as read", keys: ["Esc"] },
  { id: "sidebar", label: "Move between sidebar items", keys: ["Alt", "↑ / ↓"] },
  { id: "list", label: "Show this list", keys: ["?"] },
  // Slice 19 (AC-91): handled by the composer itself (src/lib/messages/toolbar.ts).
  { id: "bold", label: "Bold (in the composer)", keys: ["Ctrl", "B"], macKeys: ["⌘", "B"] },
  { id: "italic", label: "Italic (in the composer)", keys: ["Ctrl", "I"], macKeys: ["⌘", "I"] },
  {
    id: "strike",
    label: "Strikethrough (in the composer)",
    keys: ["Ctrl", "Shift", "X"],
    macKeys: ["⌘", "Shift", "X"],
  },
];
