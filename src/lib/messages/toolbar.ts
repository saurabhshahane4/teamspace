// AC-91 · the composer's formatting toolbar as pure text transforms. Each one takes the text and
// the selection and returns the new text and selection, writing the AC-47 markup that
// `parseMessage` (format.ts) reads back: *bold*, _italic_, ~strike~, `code`, "- " bullets,
// "1. " numbers, "> " quotes and ``` fences. Pressing the same button again on the same selection
// takes the markup off, so every button is a toggle.

export type InlineFormat = "bold" | "italic" | "strike" | "code";
export type BlockFormat = "bullets" | "numbers" | "quote" | "codeblock";
export type Format = InlineFormat | BlockFormat;

export interface Edit {
  value: string;
  start: number;
  end: number;
}

const MARK: Record<InlineFormat, string> = { bold: "*", italic: "_", strike: "~", code: "`" };

export const FORMAT_LABELS: Record<Format, string> = {
  bold: "Bold",
  italic: "Italic",
  strike: "Strikethrough",
  code: "Code",
  bullets: "Bulleted list",
  numbers: "Numbered list",
  quote: "Quote",
  codeblock: "Code block",
};

/** Every toolbar button, in order. */
export const FORMATS: readonly Format[] = [
  "bold",
  "italic",
  "strike",
  "code",
  "bullets",
  "numbers",
  "quote",
  "codeblock",
];

export function applyFormat(edit: Edit, format: Format): Edit {
  switch (format) {
    case "bold":
    case "italic":
    case "strike":
    case "code":
      return wrapInline(edit, MARK[format]);
    case "bullets":
      return prefixLines(edit, () => "- ", /^- /);
    case "numbers":
      return prefixLines(edit, (n) => `${n + 1}. `, /^\d{1,9}\. /);
    case "quote":
      return prefixLines(edit, () => "> ", /^> ?/);
    case "codeblock":
      return fence(edit);
  }
}

/**
 * Wraps the selection in `mark`. Spaces at the selection's edges stay outside the markup (the
 * parser needs the marker next to a non-space). With nothing selected, inserts a pair and puts the
 * caret between them. If the selection is already wrapped (inside or just outside it), unwraps.
 */
export function wrapInline({ value, start, end }: Edit, mark: string): Edit {
  let from = Math.min(start, end);
  let to = Math.max(start, end);
  while (from < to && /\s/.test(value[from])) from++;
  while (to > from && /\s/.test(value[to - 1])) to--;
  const n = mark.length;

  if (from === to) {
    // Caret between an empty pair: take it away again.
    if (value.slice(from - n, from) === mark && value.slice(from, from + n) === mark)
      return {
        value: value.slice(0, from - n) + value.slice(from + n),
        start: from - n,
        end: from - n,
      };
    return {
      value: value.slice(0, from) + mark + mark + value.slice(to),
      start: from + n,
      end: from + n,
    };
  }

  const inner = value.slice(from, to);
  // Markers just outside the selection.
  if (value.slice(from - n, from) === mark && value.slice(to, to + n) === mark)
    return {
      value: value.slice(0, from - n) + inner + value.slice(to + n),
      start: from - n,
      end: to - n,
    };
  // Markers inside it.
  if (inner.length >= 2 * n + 1 && inner.startsWith(mark) && inner.endsWith(mark))
    return {
      value: value.slice(0, from) + inner.slice(n, -n) + value.slice(to),
      start: from,
      end: to - 2 * n,
    };
  return {
    value: value.slice(0, from) + mark + inner + mark + value.slice(to),
    start: from + n,
    end: to + n,
  };
}

/** The start of the line holding `at`, and the end of the line holding `to`. */
function lineBounds(value: string, from: number, to: number): [number, number] {
  const lineStart = value.lastIndexOf("\n", from - 1) + 1;
  // A selection that ends right after a newline doesn't include the next line.
  const last = to > from && value[to - 1] === "\n" ? to - 1 : to;
  const nl = value.indexOf("\n", last);
  return [lineStart, nl === -1 ? value.length : nl];
}

/**
 * Puts `prefix(n)` before every selected line (the n-th non-empty one), or takes it off when every
 * non-empty selected line already has it. The selection then covers the changed lines.
 */
export function prefixLines(
  { value, start, end }: Edit,
  prefix: (n: number) => string,
  existing: RegExp,
): Edit {
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  const [lineStart, lineEnd] = lineBounds(value, from, to);
  const lines = value.slice(lineStart, lineEnd).split("\n");
  const filled = lines.filter((line) => line.trim() !== "");
  const remove = filled.length > 0 && filled.every((line) => existing.test(line));

  let n = 0;
  const changed = lines.map((line) => {
    if (remove) return line.replace(existing, "");
    if (line.trim() === "" && lines.length > 1) return line;
    // Swap a different list or quote marker rather than stacking two.
    const bare = line.replace(/^(- |\d{1,9}\. |> ?)/, "");
    return prefix(n++) + bare;
  });
  const block = changed.join("\n");
  const next = value.slice(0, lineStart) + block + value.slice(lineEnd);
  if (from === to && !remove && lines.length === 1)
    return { value: next, start: lineStart + block.length, end: lineStart + block.length };
  return { value: next, start: lineStart, end: lineStart + block.length };
}

/**
 * Puts the selected lines between ``` fences on lines of their own, or takes the fences away
 * when the selection is already a fenced block (the fences are its first and last lines, or the
 * lines just around it).
 */
export function fence({ value, start, end }: Edit): Edit {
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  const [lineStart, lineEnd] = lineBounds(value, from, to);
  const lines = value.slice(lineStart, lineEnd).split("\n");

  if (lines.length >= 2 && /^```/.test(lines[0]) && lines.at(-1)!.trim() === "```") {
    const inner = lines.slice(1, -1).join("\n");
    return {
      value: value.slice(0, lineStart) + inner + value.slice(lineEnd),
      start: lineStart,
      end: lineStart + inner.length,
    };
  }
  const before = value.slice(0, lineStart);
  const after = value.slice(lineEnd);
  const prevLine = before.endsWith("\n")
    ? before.slice(before.lastIndexOf("\n", before.length - 2) + 1, -1)
    : "";
  const nextLine = after.startsWith("\n") ? after.slice(1).split("\n")[0] : "";
  if (/^```/.test(prevLine) && nextLine.trim() === "```") {
    const inner = lines.join("\n");
    const cutStart = lineStart - prevLine.length - 1;
    const cutEnd = lineEnd + 1 + nextLine.length;
    return {
      value: value.slice(0, cutStart) + inner + value.slice(cutEnd),
      start: cutStart,
      end: cutStart + inner.length,
    };
  }

  const inner = lines.join("\n");
  const block = "```\n" + inner + "\n```";
  return {
    value: before + block + after,
    // The caret (or selection) stays on the code inside the fences.
    start: lineStart + 4,
    end: lineStart + 4 + inner.length,
  };
}

/** The parts of a key press the shortcut matcher needs. */
export interface FormatKey {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** AC-91: Ctrl/⌘+B bold, Ctrl/⌘+I italic, Ctrl/⌘+Shift+X strikethrough; null for anything else. */
export function formatShortcut(event: FormatKey): InlineFormat | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (!event.shiftKey && key === "b") return "bold";
  if (!event.shiftKey && key === "i") return "italic";
  if (event.shiftKey && key === "x") return "strike";
  return null;
}
