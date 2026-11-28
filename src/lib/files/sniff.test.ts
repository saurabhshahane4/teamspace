import { describe, expect, it } from "vitest";
import { checkType, declaredAsImage, sniffFile } from "./sniff";

// AC-56 · the type comes from the first bytes, never from the client (ADR-0020, Q-S12-4).
const bytes = (...values: number[]) => new Uint8Array(values);
const ascii = (text: string) => new TextEncoder().encode(text);

const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46);
const GIF = ascii("GIF89a\u0001\u0000\u0001\u0000");
const WEBP = new Uint8Array([...ascii("RIFF"), 0x1a, 0, 0, 0, ...ascii("WEBPVP8 ")]);
const SVG = ascii('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const HTML = ascii("<!doctype html><script>alert(1)</script>");

const FILE = { kind: "file", contentType: "application/octet-stream" };

describe("sniffFile", () => {
  it("AC-56 c1 · recognises PNG, JPEG, GIF and WebP", () => {
    expect(sniffFile(PNG)).toEqual({ kind: "image", contentType: "image/png" });
    expect(sniffFile(JPEG)).toEqual({ kind: "image", contentType: "image/jpeg" });
    expect(sniffFile(GIF)).toEqual({ kind: "image", contentType: "image/gif" });
    expect(sniffFile(WEBP)).toEqual({ kind: "image", contentType: "image/webp" });
  });

  it("AC-56 c2 · everything else is a file, SVG and HTML included", () => {
    for (const content of [SVG, HTML, ascii("hello"), bytes(), ascii("RIFF....WAVEfmt ")]) {
      expect(sniffFile(content)).toEqual(FILE);
    }
  });
});

describe("declaredAsImage", () => {
  it("AC-56 c1 · looks at the MIME type and the extension", () => {
    expect(declaredAsImage("shot.PNG", "")).toBe(true);
    expect(declaredAsImage("a.jpeg", "application/octet-stream")).toBe(true);
    expect(declaredAsImage("noext", "image/webp")).toBe(true);
    expect(declaredAsImage("logo.svg", "image/svg+xml")).toBe(false);
    expect(declaredAsImage("notes.txt", "text/plain")).toBe(false);
  });
});

describe("checkType", () => {
  it("AC-56 c1 · accepts a real image declared as one", () => {
    expect(checkType(PNG, "a.png", "image/png")).toEqual({
      ok: true,
      kind: "image",
      contentType: "image/png",
    });
  });

  it("AC-56 c2 · refuses an SVG or HTML page renamed .png", () => {
    expect(checkType(SVG, "evil.png", "image/png")).toEqual({ ok: false });
    expect(checkType(HTML, "evil.png", "")).toEqual({ ok: false });
    expect(checkType(HTML, "x", "image/jpeg")).toEqual({ ok: false });
  });

  it("AC-56 c2 · keeps a genuine SVG, HTML or text file as a plain file", () => {
    expect(checkType(SVG, "logo.svg", "image/svg+xml")).toEqual({ ok: true, ...FILE });
    expect(checkType(HTML, "page.html", "text/html")).toEqual({ ok: true, ...FILE });
  });

  it("AC-56 c1 · trusts the bytes when a real image has no image name", () => {
    expect(checkType(PNG, "picture.bin", "application/octet-stream")).toEqual({
      ok: true,
      kind: "image",
      contentType: "image/png",
    });
  });
});
