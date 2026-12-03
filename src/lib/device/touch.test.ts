import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { menuButtonMark } from "@/components/workspace/menu-button-mark";
import { LONG_PRESS_MS, LONG_PRESS_SLOP, createLongPress, startsLongPress } from "./long-press";
import { keyboardInset } from "./keyboard-inset";
import { enterSends, pageTitle } from "./pointer";

// Slice 21 (docs/plans/slice-21.md §5.2): the pure rules behind the phone frame.

/** A stand-in for an element: `closest` answers for the selectors it is "inside". */
function target(inside: string[] = []) {
  return {
    closest: (selector: string) =>
      selector
        .split(",")
        .map((part) => part.trim())
        .some((part) => inside.includes(part))
        ? {}
        : null,
  } as unknown as Element;
}

const touch = (x = 100, y = 100, inside: string[] = []) => ({
  pointerType: "touch",
  clientX: x,
  clientY: y,
  target: target(inside),
});

describe("AC-105 · long-press (MR-5)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("AC-105 c1 · a 500 ms press opens it, once, and the click that follows is swallowed", () => {
    const onLongPress = vi.fn();
    const press = createLongPress({ onLongPress });
    expect(LONG_PRESS_MS).toBe(500);
    press.down(touch());
    vi.advanceTimersByTime(499);
    expect(onLongPress).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    press.up();
    expect(press.consumeClick()).toBe(true);
    expect(press.consumeClick()).toBe(false);
  });

  it("AC-105 c2 · lifting the finger early is a tap, not a long press", () => {
    const onLongPress = vi.fn();
    const press = createLongPress({ onLongPress });
    press.down(touch());
    vi.advanceTimersByTime(300);
    press.up();
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();
    expect(press.consumeClick()).toBe(false);
  });

  it("AC-105 c3 · moving more than 10 px (a scroll) cancels it; a small wobble doesn't", () => {
    expect(LONG_PRESS_SLOP).toBe(10);
    const onLongPress = vi.fn();
    const press = createLongPress({ onLongPress });
    press.down(touch(100, 100));
    press.move({ clientX: 106, clientY: 107 }); // 9.2 px
    vi.advanceTimersByTime(500);
    expect(onLongPress).toHaveBeenCalledTimes(1);

    const scrolled = vi.fn();
    const scroll = createLongPress({ onLongPress: scrolled });
    scroll.down(touch(100, 100));
    scroll.move({ clientX: 100, clientY: 111 });
    vi.advanceTimersByTime(1000);
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("AC-105 c4 · a press on a link, in a code block or on a control is left to the browser", () => {
    for (const inside of ["a", "pre", "code", "button", "textarea", "input", "dialog"]) {
      expect(startsLongPress(touch(0, 0, [inside])), inside).toBe(false);
      const onLongPress = vi.fn();
      const press = createLongPress({ onLongPress });
      press.down(touch(0, 0, [inside]));
      vi.advanceTimersByTime(1000);
      expect(onLongPress, inside).not.toHaveBeenCalled();
    }
    expect(startsLongPress(touch())).toBe(true);
  });

  it("AC-105 c5 · a mouse press never long-presses; cancel (a second finger, the page hiding) stops it", () => {
    const onLongPress = vi.fn();
    const press = createLongPress({ onLongPress });
    press.down({ ...touch(), pointerType: "mouse" });
    vi.advanceTimersByTime(1000);
    press.down(touch());
    press.cancel();
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();
  });
});

describe("AC-103 · the menu button's mark", () => {
  const none = { has: () => false };

  it("AC-103 c1 · nothing when only the open conversation has unread messages", () => {
    expect(menuButtonMark({ c1: 3 }, {}, none, "c1")).toBeNull();
    expect(menuButtonMark({}, {}, none, null)).toBeNull();
  });

  it("AC-103 c2 · a dot for unread messages elsewhere, but not in a muted conversation", () => {
    expect(menuButtonMark({ c1: 3, c2: 1 }, {}, none, "c1")).toEqual({ kind: "dot" });
    expect(menuButtonMark({ c2: 1 }, {}, new Set(["c2"]), "c1")).toBeNull();
  });

  it("AC-103 c3 · a count of mentions elsewhere, even in a muted conversation (AC-53)", () => {
    expect(menuButtonMark({ c2: 4 }, { c1: 2, c2: 1, c3: 2 }, new Set(["c3"]), "c1")).toEqual({
      kind: "count",
      count: 3,
    });
  });
});

describe("AC-106 · Enter on a touch screen (MR-4)", () => {
  it("AC-106 c1 · Enter sends with a fine pointer and makes a new line with a coarse one", () => {
    expect(enterSends({ coarse: false, ctrlOrMeta: false })).toBe(true);
    expect(enterSends({ coarse: true, ctrlOrMeta: false })).toBe(false);
  });

  it("AC-106 c2 · Ctrl/⌘+Enter sends on any device (a tablet with a keyboard)", () => {
    expect(enterSends({ coarse: true, ctrlOrMeta: true })).toBe(true);
  });
});

describe("AC-106 · the composer stays above the on-screen keyboard", () => {
  it("AC-106 c4 · where the browser doesn't resize the page (iOS Safari), the keyboard's height is the gap under the visual viewport", () => {
    // Keyboard up: the visual viewport is 500 of the 844 px window, not scrolled.
    expect(keyboardInset({ innerHeight: 844, height: 500, offsetTop: 0 })).toBe(344);
    // The browser panned the visual viewport up by 100 px to show the field.
    expect(keyboardInset({ innerHeight: 844, height: 500, offsetTop: 100 })).toBe(244);
  });

  it("AC-106 c5 · no inset when the browser already resized the page (Android) or there's no keyboard; never negative", () => {
    expect(keyboardInset({ innerHeight: 500, height: 500, offsetTop: 0 })).toBe(0);
    expect(keyboardInset({ innerHeight: 844, height: 844, offsetTop: 0 })).toBe(0);
    expect(keyboardInset({ innerHeight: 844, height: 900, offsetTop: 0 })).toBe(0);
    // A pinch zoom also shrinks the visual viewport: small gaps aren't a keyboard.
    expect(keyboardInset({ innerHeight: 844, height: 800, offsetTop: 0 })).toBe(0);
  });
});

describe("AC-103 · the app bar's title", () => {
  const ws = "w1";
  it("AC-103 c4 · each workspace page has a title; a conversation's comes from the page", () => {
    expect(pageTitle("/w/w1/activity", ws)).toBe("Activity");
    expect(pageTitle("/w/w1/unreads", ws)).toBe("Unreads");
    expect(pageTitle("/w/w1/threads", ws)).toBe("Threads");
    expect(pageTitle("/w/w1/saved", ws)).toBe("Saved");
    expect(pageTitle("/w/w1/scheduled", ws)).toBe("Scheduled");
    expect(pageTitle("/w/w1/search", ws)).toBe("Search");
    expect(pageTitle("/w/w1/browse", ws)).toBe("Browse channels");
    expect(pageTitle("/w/w1/invite", ws)).toBe("Invite people");
    expect(pageTitle("/w/w1/settings/profile", ws)).toBe("Settings");
    expect(pageTitle("/w/w1/c/c1", ws)).toBeNull();
    expect(pageTitle("/w/w1", ws)).toBeNull();
  });
});
