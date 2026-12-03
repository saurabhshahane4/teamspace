// AC-102 · from the tokenizer's scopes to a handful of semantic kinds (ADR-0027). A kind is a colour
// token (`code-keyword`, …) in design/tokens.json; the UI renders each piece as a text node inside a
// span with that class, never as HTML (security rule 7).

export const CODE_TOKEN_KINDS = [
  "comment",
  "keyword",
  "string",
  "number",
  "function",
  "type",
  "tag",
  "attribute",
  "inserted",
  "deleted",
] as const;
export type CodeTokenKind = (typeof CODE_TOKEN_KINDS)[number];

/** A run of code text and its kind; null is the block's normal text colour. */
export interface CodePiece {
  text: string;
  kind: CodeTokenKind | null;
}
export type CodeLine = CodePiece[];

/**
 * TextMate scope prefixes, in priority order within one scope. A scope matches a rule when it is the
 * prefix itself or starts with it followed by a dot.
 */
const RULES: readonly (readonly [string, CodeTokenKind | "plain"])[] = [
  ["comment", "comment"],
  ["punctuation.definition.comment", "comment"],
  ["markup.inserted", "inserted"],
  ["markup.deleted", "deleted"],
  ["string", "string"],
  ["markup.inline.raw", "string"],
  ["entity.name.tag", "tag"],
  ["entity.other.attribute-name", "attribute"],
  ["support.type.property-name", "attribute"],
  ["meta.object-literal.key", "attribute"],
  ["entity.name.function", "function"],
  ["support.function", "function"],
  ["entity.name.type", "type"],
  ["entity.name.class", "type"],
  ["entity.other.inherited-class", "type"],
  ["support.type", "type"],
  ["support.class", "type"],
  ["constant.numeric", "number"],
  ["constant.language", "number"],
  ["constant.character", "number"],
  ["support.constant", "number"],
  // Operators are plain text even inside a keyword-ish scope.
  ["keyword.operator", "plain"],
  ["keyword", "keyword"],
  ["storage", "keyword"],
  ["variable.language", "keyword"],
  ["markup.heading", "keyword"],
];

const matches = (scope: string, prefix: string) =>
  scope === prefix || scope.startsWith(`${prefix}.`);

/** The kind of a token from its scopes (outermost first): the innermost scope with a rule wins. */
export function classifyScopes(scopes: readonly string[]): CodeTokenKind | null {
  for (let at = scopes.length - 1; at >= 0; at--) {
    const rule = RULES.find(([prefix]) => matches(scopes[at], prefix));
    if (rule) return rule[1] === "plain" ? null : rule[1];
  }
  return null;
}

/** The shape of Shiki's `codeToTokensBase(…, { includeExplanation: "scopeName" })`. */
export interface ExplainedToken {
  content: string;
  explanation?: { content: string; scopes: { scopeName: string }[] }[];
}

/** Lines of pieces, neighbours of the same kind merged. The text is kept exactly. */
export function linesFromTokens(lines: readonly (readonly ExplainedToken[])[]): CodeLine[] {
  return lines.map((tokens) => {
    const line: CodeLine = [];
    const push = (text: string, kind: CodeTokenKind | null) => {
      if (text === "") return;
      const last = line.at(-1);
      if (last && last.kind === kind) last.text += text;
      else line.push({ text, kind });
    };
    for (const token of tokens) {
      if (!token.explanation || token.explanation.length === 0) push(token.content, null);
      else
        for (const part of token.explanation)
          push(part.content, classifyScopes(part.scopes.map((scope) => scope.scopeName)));
    }
    return line;
  });
}
