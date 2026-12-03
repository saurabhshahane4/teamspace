"use client";

import { useEffect } from "react";

// AC-106 · the composer stays just above the on-screen keyboard (ADR-0028). Chrome on Android
// honours `interactive-widget=resizes-content` (the viewport export), so the page itself shrinks.
// iOS Safari doesn't: the keyboard covers the bottom of the layout and only the visual viewport
// shrinks. There, the gap under the visual viewport is the keyboard; the frame subtracts it
// (`--keyboard-inset`), so the composer sits on top of the keyboard.

/** Below this, a smaller visual viewport is a pinch zoom or a toolbar, not a keyboard. */
const KEYBOARD_MIN_PX = 120;

export function keyboardInset({
  innerHeight,
  height,
  offsetTop,
}: {
  innerHeight: number;
  height: number;
  offsetTop: number;
}): number {
  const gap = Math.round(innerHeight - height - offsetTop);
  return gap >= KEYBOARD_MIN_PX ? gap : 0;
}

/** Keeps `--keyboard-inset` on <html> up to date while the visual viewport changes. */
export function KeyboardInset() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const update = () => {
      const inset = keyboardInset({
        innerHeight: window.innerHeight,
        height: viewport.height,
        offsetTop: viewport.offsetTop,
      });
      root.style.setProperty("--keyboard-inset", `${inset}px`);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      root.style.removeProperty("--keyboard-inset");
    };
  }, []);
  return null;
}
