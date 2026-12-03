import tokens from "../../../design/tokens.json";

// AC-109 · the home-screen icon (ADR-0028): a tile in the brand colours with the workspace mark,
// drawn by src/app/icon.tsx and src/app/apple-icon.tsx from the colour tokens.

/** The manifest's icon sizes (Android asks for 192 and 512). */
export const ICON_SIZES = [192, 512] as const;

/** The Apple touch icon's size. */
export const APPLE_ICON_SIZE = 180;

const light = (name: string) =>
  (tokens.color.find((token) => token.name === name)!.value as { light: string }).light;

/** The icon's colours: the chrome backdrop, an accent tile and the mark in on-accent. */
export function iconColors() {
  return { background: light("chrome"), tile: light("accent"), mark: light("on-accent") };
}
