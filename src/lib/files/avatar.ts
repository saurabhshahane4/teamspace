// Avatars (docs/plans/slice-14.md Q-S14-2; AC-66). The limits live here so the browser, the route
// and the tests agree. The server decides what a file is from its bytes (src/lib/files/sniff.ts).

export const AVATAR_BUCKET = "avatars";
/** AC-66: PNG, JPEG or WebP up to 5 MB, the size of the file the person picked. */
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
/** What the browser crops to: a square this many pixels on a side. */
export const AVATAR_SIZE = 256;
/** The object name's extension by sniffed type; GIF and anything else isn't an avatar. */
export const AVATAR_EXTENSIONS: Record<string, string | undefined> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};
/** The `accept` attribute of the picker. */
export const AVATAR_ACCEPT = "image/png,image/jpeg,image/webp";
/** How long a signed avatar link lives, and how long the browser may reuse the redirect. */
export const AVATAR_LINK_SECONDS = 300;
export const AVATAR_CACHE_SECONDS = 240;
