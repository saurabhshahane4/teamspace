import { describe, expect, it } from "vitest";
import { type KeyInfo, isTypingTarget, matchShortcut, SHORTCUTS } from "./keys";

// AC-63 · which key presses are shortcuts (docs/plans/slice-8.md Q-S8-9..Q-S8-11, §5 risks).

const press = (key: string, init: Partial<KeyInfo> = {}): KeyInfo => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  defaultPrevented: false,
  target: { tagName: "BODY", isContentEditable: false },
  ...init,
});
const inField = { tagName: "TEXTAREA", isContentEditable: false } as const;

describe("AC-63 · matchShortcut", () => {
  it("AC-65 · Ctrl+, and ⌘+, open Settings, even from a text field; a bare comma or a shifted one doesn't", () => {
    expect(matchShortcut(press(",", { ctrlKey: true }))).toBe("settings");
    expect(matchShortcut(press(",", { metaKey: true }))).toBe("settings");
    expect(matchShortcut(press(",", { ctrlKey: true, target: inField }))).toBe("settings");
    expect(matchShortcut(press(","))).toBeNull();
    expect(matchShortcut(press(",", { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(matchShortcut(press(",", { ctrlKey: true, altKey: true }))).toBeNull();
    expect(matchShortcut(press(",", { ctrlKey: true, isComposing: true }))).toBeNull();
  });

  it("AC-63 · Ctrl+K and ⌘+K open the quick switcher, even from a text field", () => {
    expect(matchShortcut(press("k", { ctrlKey: true }))).toBe("switcher");
    expect(matchShortcut(press("k", { metaKey: true }))).toBe("switcher");
    expect(matchShortcut(press("K", { ctrlKey: true }))).toBe("switcher");
    expect(matchShortcut(press("k", { ctrlKey: true, target: inField }))).toBe("switcher");
  });

  it("AC-63 · a plain k, or k with Alt or Shift added, isn't the switcher", () => {
    expect(matchShortcut(press("k"))).toBeNull();
    expect(matchShortcut(press("k", { ctrlKey: true, altKey: true }))).toBeNull();
    expect(matchShortcut(press("k", { ctrlKey: true, shiftKey: true }))).toBeNull();
  });

  it("AC-63 · Alt+↓ and Alt+↑ move between sidebar items, from anywhere", () => {
    expect(matchShortcut(press("ArrowDown", { altKey: true }))).toBe("sidebar-next");
    expect(matchShortcut(press("ArrowUp", { altKey: true }))).toBe("sidebar-previous");
    expect(matchShortcut(press("ArrowDown", { altKey: true, target: inField }))).toBe(
      "sidebar-next",
    );
  });

  it("AC-63 · arrows without Alt, or with Ctrl, ⌘ or Shift too, are left alone", () => {
    expect(matchShortcut(press("ArrowDown"))).toBeNull();
    expect(matchShortcut(press("ArrowUp"))).toBeNull();
    expect(matchShortcut(press("ArrowDown", { altKey: true, ctrlKey: true }))).toBeNull();
    expect(matchShortcut(press("ArrowDown", { altKey: true, metaKey: true }))).toBeNull();
    expect(matchShortcut(press("ArrowUp", { altKey: true, shiftKey: true }))).toBeNull();
  });

  it("AC-63 · ? opens the list when not typing in a field", () => {
    expect(matchShortcut(press("?", { shiftKey: true }))).toBe("list");
    expect(matchShortcut(press("?"))).toBe("list");
  });

  it("AC-63 · ? typed into a field, an editable element or an IME composition is text, not a shortcut", () => {
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT"])
      expect(
        matchShortcut(press("?", { target: { tagName, isContentEditable: false } })),
      ).toBeNull();
    expect(
      matchShortcut(press("?", { target: { tagName: "DIV", isContentEditable: true } })),
    ).toBeNull();
    expect(matchShortcut(press("?", { isComposing: true }))).toBeNull();
  });

  it("AC-63 · ? with Ctrl, ⌘ or Alt isn't the list", () => {
    expect(matchShortcut(press("?", { ctrlKey: true }))).toBeNull();
    expect(matchShortcut(press("?", { metaKey: true }))).toBeNull();
    expect(matchShortcut(press("?", { altKey: true }))).toBeNull();
  });

  it("AC-63 · Esc marks the conversation read, unless something else already used it", () => {
    expect(matchShortcut(press("Escape"))).toBe("mark-read");
    expect(matchShortcut(press("Escape", { target: inField }))).toBe("mark-read");
    expect(matchShortcut(press("Escape", { defaultPrevented: true }))).toBeNull();
    expect(matchShortcut(press("Escape", { isComposing: true }))).toBeNull();
    expect(matchShortcut(press("Escape", { ctrlKey: true }))).toBeNull();
  });

  it("AC-63 · isTypingTarget knows fields and editable elements", () => {
    expect(isTypingTarget(null)).toBe(false);
    expect(isTypingTarget({ tagName: "INPUT", isContentEditable: false })).toBe(true);
    expect(isTypingTarget({ tagName: "textarea", isContentEditable: false })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: "A", isContentEditable: false })).toBe(false);
    expect(isTypingTarget({ tagName: "BUTTON", isContentEditable: false })).toBe(false);
  });
});

describe("AC-63 · the list of shortcuts", () => {
  it("AC-63 · lists every shortcut of the AC, each once, with a label and keys", () => {
    expect(SHORTCUTS.map((s) => s.id).sort()).toEqual(
      [
        "edit-last",
        "list",
        "mark-read",
        "settings",
        "sidebar",
        "switcher",
        // Slice 19 (AC-91)
        "bold",
        "italic",
        "strike",
      ].sort(),
    );
    for (const shortcut of SHORTCUTS) {
      expect(shortcut.label.length).toBeGreaterThan(5);
      expect(shortcut.keys.length).toBeGreaterThan(0);
    }
  });

  it("AC-63 · the quick switcher entry says ⌘ on a Mac and Ctrl elsewhere", () => {
    const switcher = SHORTCUTS.find((s) => s.id === "switcher")!;
    expect(switcher.keys).toEqual(["Ctrl", "K"]);
    expect(switcher.macKeys).toEqual(["⌘", "K"]);
  });
});

describe("AC-91 · formatting shortcuts in the ? list", () => {
  it("AC-91 c4 · bold, italic and strikethrough are listed with Ctrl and ⌘ keys", () => {
    const keys = Object.fromEntries(SHORTCUTS.map((s) => [s.id, [s.keys, s.macKeys]]));
    expect(keys.bold).toEqual([
      ["Ctrl", "B"],
      ["⌘", "B"],
    ]);
    expect(keys.italic).toEqual([
      ["Ctrl", "I"],
      ["⌘", "I"],
    ]);
    expect(keys.strike).toEqual([
      ["Ctrl", "Shift", "X"],
      ["⌘", "Shift", "X"],
    ]);
  });
  it("AC-91 c4 · they aren't global shortcuts: outside the composer the keys do nothing here", () => {
    const press = {
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      isComposing: false,
      defaultPrevented: false,
      target: null,
    };
    expect(matchShortcut({ ...press, key: "b" })).toBeNull();
    expect(matchShortcut({ ...press, key: "i" })).toBeNull();
  });
});
