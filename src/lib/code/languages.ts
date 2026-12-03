// AC-102 · the languages a fenced code block is highlighted in (ADR-0027). Each grammar is its own
// chunk, imported only when a block in that language is on screen. Any other label, or none, is
// plain monospace text.

import type { LanguageInput } from "shiki/core";

export interface CodeLanguage {
  /** Shiki's grammar id. */
  id: string;
  /** What the block's header shows. */
  label: string;
  /** Fence labels that pick it, lowercase. */
  aliases: readonly string[];
  load: () => Promise<{ default: LanguageInput }>;
}

export const CODE_LANGUAGES: readonly CodeLanguage[] = [
  {
    id: "javascript",
    label: "JavaScript",
    aliases: ["js", "javascript", "mjs", "cjs"],
    load: () => import("shiki/langs/javascript.mjs"),
  },
  {
    id: "typescript",
    label: "TypeScript",
    aliases: ["ts", "typescript", "mts", "cts"],
    load: () => import("shiki/langs/typescript.mjs"),
  },
  { id: "jsx", label: "JSX", aliases: ["jsx"], load: () => import("shiki/langs/jsx.mjs") },
  { id: "tsx", label: "TSX", aliases: ["tsx"], load: () => import("shiki/langs/tsx.mjs") },
  { id: "json", label: "JSON", aliases: ["json"], load: () => import("shiki/langs/json.mjs") },
  {
    id: "python",
    label: "Python",
    aliases: ["py", "python"],
    load: () => import("shiki/langs/python.mjs"),
  },
  { id: "sql", label: "SQL", aliases: ["sql"], load: () => import("shiki/langs/sql.mjs") },
  {
    id: "shellscript",
    label: "Shell",
    aliases: ["sh", "bash", "shell", "zsh", "shellscript", "console"],
    load: () => import("shiki/langs/shellscript.mjs"),
  },
  {
    id: "html",
    label: "HTML",
    aliases: ["html", "htm"],
    load: () => import("shiki/langs/html.mjs"),
  },
  { id: "css", label: "CSS", aliases: ["css"], load: () => import("shiki/langs/css.mjs") },
  { id: "go", label: "Go", aliases: ["go", "golang"], load: () => import("shiki/langs/go.mjs") },
  { id: "java", label: "Java", aliases: ["java"], load: () => import("shiki/langs/java.mjs") },
  {
    id: "ruby",
    label: "Ruby",
    aliases: ["rb", "ruby"],
    load: () => import("shiki/langs/ruby.mjs"),
  },
  {
    id: "yaml",
    label: "YAML",
    aliases: ["yaml", "yml"],
    load: () => import("shiki/langs/yaml.mjs"),
  },
  {
    id: "markdown",
    label: "Markdown",
    aliases: ["md", "markdown"],
    load: () => import("shiki/langs/markdown.mjs"),
  },
  {
    id: "diff",
    label: "Diff",
    aliases: ["diff", "patch"],
    load: () => import("shiki/langs/diff.mjs"),
  },
];

const BY_ALIAS = new Map(
  CODE_LANGUAGES.flatMap((language) => language.aliases.map((alias) => [alias, language])),
);

/** The language a fence label names, or null for any other label or none (plain text). */
export function resolveLanguage(label: string | null | undefined): CodeLanguage | null {
  if (!label) return null;
  return BY_ALIAS.get(label.toLowerCase()) ?? null;
}
