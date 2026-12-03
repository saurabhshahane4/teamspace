// AC-101 · motion (docs/decisions.md VP-5): at most 200 ms, from the motion tokens, and none with
// the system's reduced-motion setting. The CSS in globals.css does the drawing; this tells code that
// waits for an exit (the thread panel closing) how long to wait.

/** The longest transition the app may use (AC-101). */
export const MAX_MOTION_MS = 200;

/** Parses a CSS time ("180ms", "0.18s"); 0 for anything else. */
export function parseCssTime(value: string): number {
  const match = /^\s*([\d.]+)(ms|s)\s*$/.exec(value);
  if (!match) return 0;
  const ms = Number(match[1]) * (match[2] === "s" ? 1000 : 1);
  return Number.isFinite(ms) ? Math.min(ms, MAX_MOTION_MS) : 0;
}

/** How long an exit transition lasts here: `--duration-base`, or 0 with reduced motion. */
export function exitDuration(): number {
  if (typeof window === "undefined") return 0;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return 0;
  return parseCssTime(
    getComputedStyle(document.documentElement).getPropertyValue("--duration-base"),
  );
}
