import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CodeLines } from "@/components/channel/code-block";
import { tokenize } from "./highlighter";
import { CODE_LANGUAGES, resolveLanguage } from "./languages";
import { classifyScopes, linesFromTokens } from "./tokens";

// AC-102 · code highlighting: a tokenizer gives tokens, never HTML; tokens become React text
// elements with semantic colour classes (security rule 7, ADR-0027).

describe("AC-102 · languages", () => {
  it("AC-102 c2 · the fence label picks one of the 15 languages, by name or common alias", () => {
    const picks = Object.fromEntries(
      ["js", "ts", "jsx", "tsx", "json", "py", "sql", "sh", "bash", "html", "css", "go", "java"]
        .concat(["rb", "yml", "yaml", "md", "diff", "TypeScript", "Python"])
        .map((label) => [label, resolveLanguage(label)?.id]),
    );
    expect(picks).toEqual({
      js: "javascript",
      ts: "typescript",
      jsx: "jsx",
      tsx: "tsx",
      json: "json",
      py: "python",
      sql: "sql",
      sh: "shellscript",
      bash: "shellscript",
      html: "html",
      css: "css",
      go: "go",
      java: "java",
      rb: "ruby",
      yml: "yaml",
      yaml: "yaml",
      md: "markdown",
      diff: "diff",
      TypeScript: "typescript",
      Python: "python",
    });
    expect(new Set(CODE_LANGUAGES.map((language) => language.id)).size).toBe(16);
  });

  it("AC-102 c3 · any other label, or none, is plain text", () => {
    expect(resolveLanguage("rust")).toBeNull();
    expect(resolveLanguage("")).toBeNull();
    expect(resolveLanguage(undefined)).toBeNull();
    expect(resolveLanguage("__proto__")).toBeNull();
    expect(resolveLanguage("constructor")).toBeNull();
  });
});

describe("AC-102 · scopes to semantic kinds", () => {
  it("AC-102 c4 · the innermost scope that means something wins", () => {
    expect(classifyScopes(["source.ts", "comment.line.double-slash.ts"])).toBe("comment");
    expect(
      classifyScopes([
        "source.ts",
        "string.quoted.double.ts",
        "punctuation.definition.string.begin.ts",
      ]),
    ).toBe("string");
    expect(classifyScopes(["source.ts", "meta.block.ts", "keyword.control.flow.ts"])).toBe(
      "keyword",
    );
    expect(classifyScopes(["source.ts", "storage.type.function.ts"])).toBe("keyword");
    expect(classifyScopes(["source.ts", "keyword.operator.assignment.ts"])).toBeNull();
    expect(classifyScopes(["source.ts", "constant.numeric.decimal.ts"])).toBe("number");
    expect(classifyScopes(["source.ts", "meta.function.ts", "entity.name.function.ts"])).toBe(
      "function",
    );
    expect(classifyScopes(["source.ts", "support.type.primitive.ts"])).toBe("type");
    expect(classifyScopes(["source.json", "support.type.property-name.json"])).toBe("attribute");
    expect(classifyScopes(["text.html.basic", "meta.tag", "entity.name.tag.html"])).toBe("tag");
    expect(classifyScopes(["text.html.basic", "entity.other.attribute-name.html"])).toBe(
      "attribute",
    );
    expect(classifyScopes(["source.diff", "markup.inserted.diff"])).toBe("inserted");
    expect(classifyScopes(["source.diff", "markup.deleted.diff"])).toBe("deleted");
    expect(classifyScopes(["source.ts", "meta.var.expr.ts"])).toBeNull();
    expect(classifyScopes([])).toBeNull();
  });

  it("AC-102 c5 · tokens become lines of text pieces; neighbours of one kind merge; nothing is lost", () => {
    const lines = linesFromTokens([
      [
        {
          content: "let a = 1",
          explanation: [
            { content: "let", scopes: [{ scopeName: "storage.type.ts" }] },
            { content: " ", scopes: [{ scopeName: "source.ts" }] },
            { content: "a", scopes: [{ scopeName: "variable.other.ts" }] },
            { content: " = ", scopes: [{ scopeName: "keyword.operator.assignment.ts" }] },
            { content: "1", scopes: [{ scopeName: "constant.numeric.decimal.ts" }] },
          ],
        },
      ],
      [{ content: "plain" }],
      [],
    ]);
    expect(lines).toEqual([
      [
        { text: "let", kind: "keyword" },
        { text: " a = ", kind: null },
        { text: "1", kind: "number" },
      ],
      [{ text: "plain", kind: null }],
      [],
    ]);
  });
});

const ATTACKS = [
  "<script>alert(1)</script>",
  '<img src=x onerror="alert(1)">',
  "<svg/onload=alert(1)>",
  '"><iframe src="javascript:alert(1)"></iframe>',
];

describe("AC-102 · injection through highlighted code", () => {
  for (const language of CODE_LANGUAGES) {
    it(`AC-102 c6 · markup inside a ${language.label} block renders as text`, async () => {
      const code = `${ATTACKS.join("\n")}\nconst x = "</code></pre><script>x()</script>";`;
      const lines = await tokenize(code, language);
      // Lossless: the pieces put back together are exactly the code.
      expect(lines.map((line) => line.map((piece) => piece.text).join("")).join("\n")).toBe(code);
      const html = renderToStaticMarkup(createElement(CodeLines, { lines }));
      expect(html).not.toMatch(/<(script|img|svg|iframe)\b/i);
      expect(html).not.toContain("</pre>");
      // What the reader sees is the code, character for character.
      const shown = html
        .replace(/<[^>]+>/g, "")
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&quot;", '"')
        .replaceAll("&#x27;", "'")
        .replaceAll("&amp;", "&");
      expect(shown).toBe(code);
      // Only span elements, each with at most a token class: never style, event or URL attributes.
      // (Typed `<` and `>` are escaped, so every real tag starts with `<` here.)
      for (const tag of html.matchAll(/<(\w+)([^>]*)>/g)) {
        expect(tag[1]).toBe("span");
        expect(tag[2]).toMatch(/^( class="text-code-[a-z]+( italic)?")?$/);
      }
    });
  }

  it("AC-102 c7 · a TypeScript block gets keyword, string, number, comment and function colours", async () => {
    const lines = await tokenize(
      'function add(a: number) {\n  return a + 1; // one\n}\nconst s = "hi";',
      resolveLanguage("ts")!,
    );
    const kinds = new Set(lines.flat().map((piece) => piece.kind));
    for (const kind of ["keyword", "string", "number", "comment", "function", "type"])
      expect(kinds, kind).toContain(kind);
    const html = renderToStaticMarkup(createElement(CodeLines, { lines }));
    expect(html).toContain('<span class="text-code-keyword">function</span>');
  });
});
