// AC-47 · the formatting subset (docs/plans/slice-8.md Q-S8-15), parsed into a tree. The tree has
// no node that carries markup: the UI turns each node into a React element or a text node, so a
// body is never HTML (security rule 7, ADR-0007). Anything the grammar doesn't match stays text.
//
//   Inline  *bold*  _italic_  ~strike~  `code`  http(s) links  <@id> mentions
//   Blocks  ``` fences ```  > quotes  - bullets  1. numbers  paragraphs

export type Inline =
  | { type: "text"; text: string }
  | { type: "mention"; userId: string }
  | { type: "bold" | "italic" | "strike"; children: Inline[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string; text: string };

export type Block =
  | { type: "paragraph"; children: Inline[] }
  /** `lang`: the fence's label (```ts), when it has one (AC-102). */
  | { type: "code"; text: string; lang?: string }
  | { type: "quote"; children: Inline[] }
  | { type: "list"; ordered: boolean; start: number; items: Inline[][] };

const MARKERS = { "*": "bold", _: "italic", "~": "strike" } as const;
type Marker = keyof typeof MARKERS;
const isMarker = (char: string): char is Marker => char in MARKERS;

/** Bold, italic and strike nest this deep; deeper markers stay as typed. */
const MAX_DEPTH = 4;

const MENTION = /<@([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})>/y;
const URL_AT = /https?:\/\/[^\s<>]+/y;

const isSpace = (char: string | undefined) => char === undefined || /\s/.test(char);
const isWord = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char);

/** Blocks of a message body, in order. */
export function parseMessage(body: string): Block[] {
  const lines = body.split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") {
      i++;
      continue;
    }

    // A fenced block: an opening ``` line (with an optional label) and a closing ``` line.
    const fence = /^```([\w+-]*)\s*$/.exec(line);
    if (fence) {
      const end = lines.findIndex((candidate, at) => at > i && candidate.trim() === "```");
      if (end !== -1) {
        const text = lines.slice(i + 1, end).join("\n");
        blocks.push(fence[1] ? { type: "code", text, lang: fence[1] } : { type: "code", text });
        i = end + 1;
        continue;
      }
    }

    if (/^>/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^>/.test(lines[i])) quoted.push(lines[i++].replace(/^> ?/, ""));
      blocks.push({ type: "quote", children: parseInline(quoted.join("\n")) });
      continue;
    }

    const bullet = /^- (.+)$/;
    const number = /^(\d{1,9})\. (.+)$/;
    if (bullet.test(line) || number.test(line)) {
      const ordered = !bullet.test(line);
      const pattern = ordered ? number : bullet;
      const start = ordered ? Number(number.exec(line)![1]) : 1;
      const items: Inline[][] = [];
      while (i < lines.length && pattern.test(lines[i])) {
        const match = pattern.exec(lines[i++])!;
        items.push(parseInline(match[ordered ? 2 : 1]));
      }
      blocks.push({ type: "list", ordered, start, items });
      continue;
    }

    // A paragraph runs until a line that starts another block; its own blank lines are kept.
    const paragraph: string[] = [];
    while (i < lines.length && (paragraph.length === 0 || !startsBlock(lines, i))) {
      paragraph.push(lines[i++]);
    }
    while (paragraph.length > 0 && paragraph.at(-1)!.trim() === "") paragraph.pop();
    blocks.push({ type: "paragraph", children: parseInline(paragraph.join("\n")) });
  }
  return blocks;
}

/** Whether the line at `at` starts a block other than a paragraph. */
function startsBlock(lines: string[], at: number): boolean {
  const line = lines[at];
  if (/^>/.test(line) || /^- .+$/.test(line) || /^\d{1,9}\. .+$/.test(line)) return true;
  return (
    /^```[\w+-]*\s*$/.test(line) &&
    lines.some((other, index) => index > at && other.trim() === "```")
  );
}

/** The inline nodes of one block's text. */
export function parseInline(text: string, depth = 0): Inline[] {
  const nodes: Inline[] = [];
  let plain = "";
  const flush = () => {
    if (plain) nodes.push({ type: "text", text: plain });
    plain = "";
  };

  let i = 0;
  while (i < text.length) {
    const char = text[i];

    if (char === "<") {
      MENTION.lastIndex = i;
      const mention = MENTION.exec(text);
      if (mention) {
        flush();
        nodes.push({ type: "mention", userId: mention[1].toLowerCase() });
        i += mention[0].length;
        continue;
      }
    }

    if (char === "`" && text[i + 1] !== "`" && text[i - 1] !== "`") {
      const close = text.indexOf("`", i + 1);
      if (close > i + 1) {
        flush();
        nodes.push({ type: "code", text: text.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
    }

    if (char === "h" && !isWord(text[i - 1])) {
      const link = linkAt(text, i);
      if (link) {
        flush();
        nodes.push(link.node);
        i += link.length;
        continue;
      }
    }

    if (
      isMarker(char) &&
      depth < MAX_DEPTH &&
      !isWord(text[i - 1]) &&
      !isSpace(text[i + 1]) &&
      text[i + 1] !== char
    ) {
      const close = closerOf(text, i, char);
      if (close !== -1) {
        flush();
        nodes.push({
          type: MARKERS[char],
          children: parseInline(text.slice(i + 1, close), depth + 1),
        });
        i = close + 1;
        continue;
      }
    }

    plain += char;
    i++;
  }
  flush();
  return nodes;
}

/**
 * The position of the marker that closes the one at `open`: the first same marker after at least
 * one character, preceded by a non-space and followed by the end or a non-word character. -1 when
 * the marker is unterminated, so it stays as typed.
 */
function closerOf(text: string, open: number, marker: Marker): number {
  for (let at = text.indexOf(marker, open + 2); at !== -1; at = text.indexOf(marker, at + 1)) {
    // A doubled marker (`__init__`, `**x**`) is typed text, not formatting.
    if (
      !isSpace(text[at - 1]) &&
      text[at - 1] !== marker &&
      text[at + 1] !== marker &&
      !isWord(text[at + 1])
    )
      return at;
  }
  return -1;
}

/** An http(s) address starting at `at`, without trailing punctuation; null when it isn't one. */
function linkAt(text: string, at: number): { node: Inline; length: number } | null {
  URL_AT.lastIndex = at;
  const match = URL_AT.exec(text);
  if (!match) return null;
  let address = match[0];
  for (;;) {
    const last = address.at(-1)!;
    if (/[.,;:!?'"*_~\]}]/.test(last)) address = address.slice(0, -1);
    else if (last === ")" && count(address, ")") > count(address, "("))
      address = address.slice(0, -1);
    else break;
  }
  let href: string;
  try {
    const url = new URL(address);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    href = url.href;
  } catch {
    return null;
  }
  return { node: { type: "link", href, text: address }, length: address.length };
}

function count(text: string, char: string): number {
  let n = 0;
  for (const c of text) if (c === char) n++;
  return n;
}
