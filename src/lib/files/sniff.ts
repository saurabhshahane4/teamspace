// Decides what a file is from its first bytes, never from what the client said (ADR-0020, Q-S12-4).
// Only PNG, JPEG, GIF and WebP are images; everything else, SVG and HTML included, is a plain file
// that is only ever downloaded.

export interface Sniffed {
  kind: "image" | "file";
  contentType: string;
}

const FILE: Sniffed = { kind: "file", contentType: "application/octet-stream" };

const startsWith = (bytes: Uint8Array, prefix: number[], at = 0) =>
  bytes.length >= at + prefix.length && prefix.every((value, i) => bytes[at + i] === value);
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

export function sniffFile(bytes: Uint8Array): Sniffed {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return { kind: "image", contentType: "image/png" };
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { kind: "image", contentType: "image/jpeg" };
  if (startsWith(bytes, ascii("GIF87a")) || startsWith(bytes, ascii("GIF89a")))
    return { kind: "image", contentType: "image/gif" };
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8))
    return { kind: "image", contentType: "image/webp" };
  return FILE;
}

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp"]);

/** The name or the declared type claims one of the four image types. */
export function declaredAsImage(name: string, declaredType: string): boolean {
  const extension = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  return IMAGE_TYPES.has(declaredType.toLowerCase()) || IMAGE_EXTENSIONS.has(extension);
}

/**
 * A file declared as an image whose bytes aren't one is refused: that is an SVG or HTML page
 * dressed up as a picture. Anything else is accepted as what its bytes say it is.
 */
export function checkType(
  bytes: Uint8Array,
  name: string,
  declaredType: string,
): ({ ok: true } & Sniffed) | { ok: false } {
  const sniffed = sniffFile(bytes);
  if (sniffed.kind === "file" && declaredAsImage(name, declaredType)) return { ok: false };
  return { ok: true, ...sniffed };
}
