// AC-96 · "big emoji": a message whose text is only 1 to 3 standard emoji (spaces and line breaks
// allowed, nothing else) is shown larger. "Standard" is Unicode's RGI set (recommended for general
// interchange): it covers ZWJ sequences (👩‍💻), skin tones (👍🏽), flags (🇮🇳, 🏴󠁧󠁢󠁳󠁣󠁴󠁿) and keycaps
// (1️⃣), and leaves out bare digits, `#`, `*` and text-presentation symbols (©) that Unicode also
// calls "emoji". One emoji is one grapheme, so a family counts once.

export const BIG_EMOJI_MAX = 3;

// Built at runtime: the `v` flag needs an ES2024 target in TypeScript; older engines throw, and the
// message then simply stays normal size.
let rgi: RegExp | null | undefined;
function rgiEmoji(): RegExp | null {
  if (rgi === undefined) {
    try {
      rgi = new RegExp("^\\p{RGI_Emoji}$", "v");
    } catch {
      rgi = null;
    }
  }
  return rgi;
}

let segmenter: Intl.Segmenter | null | undefined;
function graphemes(text: string): string[] | null {
  if (segmenter === undefined)
    segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter() : null;
  if (!segmenter) return null;
  return [...segmenter.segment(text)].map((part) => part.segment);
}

/** True when `body` is 1 to 3 standard emoji and white space, and nothing else (AC-96). */
export function isBigEmoji(body: string): boolean {
  const text = body.trim();
  // A cheap bound first: the longest RGI emoji (a flag tag sequence) is 14 UTF-16 units.
  if (text === "" || text.length > BIG_EMOJI_MAX * 16 + 8) return false;
  const pattern = rgiEmoji();
  const parts = graphemes(text);
  if (!pattern || !parts) return false;
  let count = 0;
  for (const part of parts) {
    if (/^\s+$/.test(part)) continue;
    if (!pattern.test(part)) return false;
    count++;
    if (count > BIG_EMOJI_MAX) return false;
  }
  return count > 0;
}
