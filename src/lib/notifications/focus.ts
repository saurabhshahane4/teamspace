// AC-52 · does another tab of this browser have focus? Tabs tell each other when they gain or lose
// it (and repeat it while they keep it), so a focused tab silences the background ones. An entry
// that stops repeating (a crashed tab sends no "blurred") stops counting after `ttl` (Q-S11-22).

export class FocusTracker {
  private readonly seen = new Map<string, number>();

  constructor(private readonly ttl = 40_000) {}

  report(tabId: string, focused: boolean, at: number) {
    if (focused) this.seen.set(tabId, at);
    else this.seen.delete(tabId);
  }

  otherFocused(now: number): boolean {
    for (const [tab, at] of this.seen) {
      if (now - at <= this.ttl) return true;
      this.seen.delete(tab);
    }
    return false;
  }
}

/** A tab is focused when the document has focus and the page is visible (Q-S11-22). */
export function thisTabFocused(): boolean {
  return document.hasFocus() && document.visibilityState === "visible";
}
