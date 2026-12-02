// AC-102 · the tokenizer (ADR-0027): Shiki's core with its JavaScript regex engine (no WebAssembly)
// and one grammar per language, all loaded on demand. It returns tokens with their TextMate scopes;
// the theme below has no colours because the colours come from our own semantic tokens
// (`linesFromTokens`). Nothing here produces HTML.

import type { HighlighterCore, ThemeRegistrationRaw } from "shiki/core";
import type { CodeLanguage } from "./languages";
import { linesFromTokens, type CodeLine } from "./tokens";

/** An empty theme: Shiki needs one to tokenize; scopes are read from the explanation instead. */
const THEME: ThemeRegistrationRaw = { name: "teamspace-scopes", type: "light", settings: [] };

/** Longer code is shown as plain text: tokenizing it would hold up the page for little gain. */
export const MAX_HIGHLIGHT_CHARS = 20_000;

let core: Promise<HighlighterCore> | null = null;
const grammars = new Map<string, Promise<void>>();

function highlighter(): Promise<HighlighterCore> {
  core ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
    ]);
    return createHighlighterCore({
      themes: [THEME],
      langs: [],
      engine: createJavaScriptRegexEngine(),
    });
  })();
  core.catch(() => {
    core = null; // a failed chunk load can be tried again on the next block
  });
  return core;
}

async function ensureGrammar(h: HighlighterCore, language: CodeLanguage) {
  let loading = grammars.get(language.id);
  if (!loading) {
    loading = language.load().then((grammar) => h.loadLanguage(grammar.default));
    grammars.set(language.id, loading);
    loading.catch(() => grammars.delete(language.id));
  }
  await loading;
}

/** The code's lines as pieces with semantic kinds. Rejects if a chunk can't load. */
export async function tokenize(code: string, language: CodeLanguage): Promise<CodeLine[]> {
  const h = await highlighter();
  await ensureGrammar(h, language);
  return linesFromTokens(
    h.codeToTokensBase(code, {
      lang: language.id,
      theme: THEME.name,
      includeExplanation: "scopeName",
    }),
  );
}
