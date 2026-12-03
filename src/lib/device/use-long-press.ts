"use client";

import { useEffect, useRef, type RefObject } from "react";
import { buzz, createLongPress } from "./long-press";
import { matches, NARROW_QUERY, TOUCH_QUERY } from "./pointer";

/**
 * AC-105 · long-press on `element` (below `tablet`, or on a touch screen) calls `onLongPress`
 * (MR-5: 500 ms, 10 px slop; links, code and controls are left alone), with a short vibration where
 * supported. The click that ends a long press is swallowed, and the browser's own context menu
 * doesn't open on top of it.
 * Native listeners: the row isn't a control, its buttons are.
 */
export function useLongPress(element: RefObject<HTMLElement | null>, onLongPress: () => void) {
  const callback = useRef(onLongPress);
  useEffect(() => {
    callback.current = onLongPress;
  }, [onLongPress]);

  useEffect(() => {
    const node = element.current;
    if (!node) return;
    let pressing = false;
    const press = createLongPress({
      onLongPress: () => {
        buzz();
        callback.current();
      },
    });
    const onDown = (event: PointerEvent) => {
      // Below `tablet`, and on any touch screen: a tablet has no hover bar to reach (MR-10).
      pressing = matches(NARROW_QUERY) || matches(TOUCH_QUERY);
      if (pressing) press.down(event);
    };
    const onMove = (event: PointerEvent) => press.move(event);
    const onUp = () => press.up();
    const onCancel = () => press.cancel();
    const onClick = (event: MouseEvent) => {
      if (press.consumeClick()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    // Android opens a context menu on a long press; ours is the sheet. Links and code keep theirs.
    const onContextMenu = (event: MouseEvent) => {
      if (!pressing) return;
      const target = event.target as Element | null;
      if (target?.closest("a, pre, code, dialog")) return;
      event.preventDefault();
    };
    node.addEventListener("pointerdown", onDown);
    node.addEventListener("pointermove", onMove);
    node.addEventListener("pointerup", onUp);
    node.addEventListener("pointercancel", onCancel);
    node.addEventListener("pointerleave", onCancel);
    node.addEventListener("click", onClick, true);
    node.addEventListener("contextmenu", onContextMenu);
    return () => {
      press.cancel();
      node.removeEventListener("pointerdown", onDown);
      node.removeEventListener("pointermove", onMove);
      node.removeEventListener("pointerup", onUp);
      node.removeEventListener("pointercancel", onCancel);
      node.removeEventListener("pointerleave", onCancel);
      node.removeEventListener("click", onClick, true);
      node.removeEventListener("contextmenu", onContextMenu);
    };
  }, [element]);
}
