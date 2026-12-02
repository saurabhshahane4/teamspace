"use client";

import { Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "@/components/toast/toast-provider";
import { resolveLanguage } from "@/lib/code/languages";
import type { CodeLine, CodeTokenKind } from "@/lib/code/tokens";

// AC-102 · a fenced code block: a header with its language and a Copy button, then the code. With
// one of the 15 languages, the tokenizer loads on first use and the code is redrawn from its pieces:
// text nodes in spans with a semantic colour class, never HTML (security rule 7, ADR-0027). Until
// then, and for any other language, it is plain monospace text.

const KIND_CLASS: Record<CodeTokenKind, string> = {
  comment: "text-code-comment italic",
  keyword: "text-code-keyword",
  string: "text-code-string",
  number: "text-code-number",
  function: "text-code-function",
  type: "text-code-type",
  tag: "text-code-tag",
  attribute: "text-code-attribute",
  inserted: "text-code-inserted",
  deleted: "text-code-deleted",
};

/** Highlighted lines as React text elements; one line break between lines, as in the source. */
export function CodeLines({ lines }: { lines: readonly CodeLine[] }) {
  return (
    <>
      {lines.map((line, index) => (
        <span key={index}>
          {line.map((piece, at) =>
            piece.kind ? (
              <span key={at} className={KIND_CLASS[piece.kind]}>
                {piece.text}
              </span>
            ) : (
              piece.text
            ),
          )}
          {index < lines.length - 1 ? "\n" : null}
        </span>
      ))}
    </>
  );
}

export function CodeBlock({ text, lang }: { text: string; lang?: string }) {
  const language = resolveLanguage(lang);
  const toast = useToast();
  const [lines, setLines] = useState<{ text: string; lines: CodeLine[] } | null>(null);

  useEffect(() => {
    if (!language) return;
    let cancelled = false;
    // The tokenizer is its own chunk: it loads only when a block that needs it is shown.
    import("@/lib/code/highlighter")
      .then(({ tokenize, MAX_HIGHLIGHT_CHARS }) =>
        text.length > MAX_HIGHLIGHT_CHARS ? null : tokenize(text, language),
      )
      .then((result) => {
        if (!cancelled && result) setLines({ text, lines: result });
      })
      .catch(() => {
        // Plain text stays: highlighting is a nicety.
      });
    return () => {
      cancelled = true;
    };
  }, [text, language]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ id: "code-copied", message: "Code copied" });
    } catch {
      toast.show({ id: "code-copied", message: "Couldn't copy the code.", tone: "error" });
    }
  }

  const label = language?.label ?? (lang ? lang : "Plain text");
  const highlighted = lines && lines.text === text ? lines.lines : null;
  return (
    <div
      data-code-block
      data-language={language?.id ?? "plain"}
      data-highlighted={highlighted ? true : undefined}
      className="overflow-hidden rounded-md bg-ink-muted/15"
    >
      <div className="flex items-center justify-between gap-200 border-b border-ink-muted/30 px-200 py-050">
        <span className="caption text-ink-muted">{label}</span>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={`Copy code${language ? ` (${language.label})` : ""}`}
          className="caption flex items-center gap-050 rounded-sm px-100 py-050 text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          <Copy aria-hidden size={12} />
          Copy
        </button>
      </div>
      <pre
        // A wide block scrolls sideways, so keyboard users must be able to reach it to scroll it
        // (WCAG 2.1.1; axe scrollable-region-focusable).
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        className="code overflow-x-auto p-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
      >
        <code>{highlighted ? <CodeLines lines={highlighted} /> : text}</code>
      </pre>
    </div>
  );
}
