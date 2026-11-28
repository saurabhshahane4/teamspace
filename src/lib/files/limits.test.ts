import { describe, expect, it } from "vitest";
import {
  MAX_FILES_PER_MESSAGE,
  MAX_FILE_BYTES,
  checkSelection,
  cleanFileName,
  formatSize,
} from "./limits";

// AC-55 · the composer checks the limits before anything is uploaded (docs/plans/slice-12.md Q-S12-6).
const file = (name: string, size = 1000) => ({ name, size });

describe("file limits (AC-55)", () => {
  it("AC-55 c1 · the limits are 25 MiB per file and 10 per message", () => {
    expect(MAX_FILE_BYTES).toBe(25 * 1024 * 1024);
    expect(MAX_FILES_PER_MESSAGE).toBe(10);
  });

  it("AC-55 c1 · accepts files within the limits", () => {
    const result = checkSelection(0, [file("a.png"), file("b.pdf", MAX_FILE_BYTES)]);
    expect(result.accepted.map((f) => f.name)).toEqual(["a.png", "b.pdf"]);
    expect(result.errors).toEqual([]);
  });

  it("AC-55 c2 · refuses a file over 25 MB by name and keeps the rest", () => {
    const result = checkSelection(0, [file("huge.zip", MAX_FILE_BYTES + 1), file("ok.txt")]);
    expect(result.accepted.map((f) => f.name)).toEqual(["ok.txt"]);
    expect(result.errors).toEqual(["huge.zip is larger than 25 MB."]);
  });

  it("AC-55 c2 · refuses an empty file", () => {
    const result = checkSelection(0, [file("empty.txt", 0)]);
    expect(result.accepted).toEqual([]);
    expect(result.errors).toEqual(["empty.txt is empty."]);
  });

  it("AC-55 c2 · keeps the first files that fit when there are too many", () => {
    const files = Array.from({ length: 12 }, (_, i) => file(`f${i}.txt`));
    const result = checkSelection(3, files);
    expect(result.accepted).toHaveLength(7);
    expect(result.accepted[0].name).toBe("f0.txt");
    expect(result.errors).toEqual(["You can attach up to 10 files."]);
  });

  it("AC-55 c2 · says so once when nothing more fits", () => {
    const result = checkSelection(10, [file("a.txt"), file("b.txt")]);
    expect(result.accepted).toEqual([]);
    expect(result.errors).toEqual(["You can attach up to 10 files."]);
  });
});

describe("formatSize", () => {
  it("AC-55 c1 · writes bytes, KB and MB the way a card shows them", () => {
    expect(formatSize(0)).toBe("0 B");
    expect(formatSize(512)).toBe("512 B");
    expect(formatSize(1536)).toBe("1.5 KB");
    expect(formatSize(2.4 * 1024 * 1024)).toBe("2.4 MB");
    expect(formatSize(MAX_FILE_BYTES)).toBe("25 MB");
  });
});

describe("cleanFileName", () => {
  it("AC-57 c1 · drops path parts, control characters and trims to 255 characters", () => {
    expect(cleanFileName("../../etc/passwd")).toBe("passwd");
    expect(cleanFileName("C:\\Users\\me\\report.pdf")).toBe("report.pdf");
    expect(cleanFileName("a\u0000b\nc.txt")).toBe("abc.txt");
    expect(cleanFileName("x".repeat(300))).toHaveLength(255);
  });

  it("AC-55 c1 · falls back to a name when nothing is left", () => {
    expect(cleanFileName("   ")).toBe("file");
    expect(cleanFileName("///")).toBe("file");
  });
});
