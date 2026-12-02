import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MessageBody } from "./message-body";

// AC-47 · what the renderer puts on the page (security rule 7): typed HTML is escaped text, and the
// only elements are the subset's.

const html = (body: string) => renderToStaticMarkup(createElement(MessageBody, { body }));

describe("AC-47 · MessageBody renders React elements, never HTML", () => {
  it("AC-47 · the subset renders as strong, em, s, code, pre, blockquote, ul, ol and a", () => {
    expect(html("*b* _i_ ~s~ `c`")).toBe(
      '<p class="whitespace-pre-wrap"><strong>b</strong> <em>i</em> <s>s</s> <code class="code rounded-sm bg-ink-muted/15 px-050">c</code></p>',
    );
    expect(html("```\nx\n```")).toContain("<pre");
    expect(html("> q")).toContain("<blockquote");
    expect(html("- a\n- b")).toMatch(/<ul[^>]*><li>a<\/li><li>b<\/li><\/ul>/);
    expect(html("3. c")).toMatch(/<ol start="3"[^>]*><li>c<\/li><\/ol>/);
  });

  it("AC-47 · typed HTML comes out escaped, so the browser shows it as text", () => {
    const out = html("<script>alert(1)</script> <img src=x onerror=alert(1)> <b>hi</b>");
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<b>");
    expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(out).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("AC-47 · HTML inside bold, a quote, a list and a code block is escaped too", () => {
    for (const body of [
      "*<script>x</script>*",
      "> <script>x</script>",
      "- <script>x</script>",
      "```\n<script>x</script>\n```",
      "`<script>x</script>`",
    ])
      expect(html(body), body).not.toContain("<script");
  });

  it("AC-47 · links open in a new tab without handing over the opener, and only http(s) is linked", () => {
    const out = html("go https://example.com/a and javascript:alert(1) and data:text/html,x");
    expect(out).toContain(
      '<a href="https://example.com/a" target="_blank" rel="noopener noreferrer nofollow"',
    );
    expect(out).not.toContain('href="javascript');
    expect(out).not.toContain('href="data');
    expect(out.match(/<a /g)).toHaveLength(1);
  });

  it("AC-47 · attributes in typed text can't become real attributes", () => {
    const out = html('https://example.com/" onmouseover="alert(1)');
    expect(out).not.toMatch(/<a [^>]*onmouseover/);
  });

  it("AC-47 · a mention token still renders as a mention chip", () => {
    const out = html("hi <@a0000000-0000-4000-8000-000000000002> *there*");
    expect(out).toContain('data-mention="other"');
    expect(out).toContain("<strong>there</strong>");
  });

  it("AC-47 · a plain message is one paragraph of its text, line breaks kept", () => {
    expect(html("hello\nworld")).toBe('<p class="whitespace-pre-wrap">hello\nworld</p>');
  });
});

describe("AC-96 · big emoji", () => {
  it("AC-96 c8 · an emoji-only message is the same text in a larger style, read as usual", () => {
    expect(html("🎉 👍")).toBe(
      '<p data-big-emoji="true" class="whitespace-pre-wrap"><span class="emoji-big">🎉 👍</span></p>',
    );
    expect(html("ok 🎉")).toBe('<p class="whitespace-pre-wrap">ok 🎉</p>');
  });
});

describe("AC-102 · code blocks", () => {
  it("AC-102 c9 · every code block shows its language and a Copy button", () => {
    const ts = html("```ts\nlet x = 1;\n```");
    expect(ts).toContain('data-language="typescript"');
    expect(ts).toContain(">TypeScript</span>");
    expect(ts).toMatch(/<button[^>]*aria-label="Copy code \(TypeScript\)"[^>]*>.*Copy<\/button>/);
    const plain = html("```\nlet x = 1;\n```");
    expect(plain).toContain('data-language="plain"');
    expect(plain).toContain(">Plain text</span>");
    const other = html("```rust\nfn main() {}\n```");
    expect(other).toContain('data-language="plain"');
    expect(other).toContain(">rust</span>");
  });

  it("AC-102 c10 · markup inside a fence of any language renders as text before highlighting", () => {
    const labels = ["", "js", "ts", "jsx", "tsx", "json", "py", "sql", "sh", "html", "css", "go"]
      .concat(["java", "rb", "yaml", "md", "diff", "rust", "zzz"])
      .map((label) => label);
    for (const label of labels) {
      const out = html(
        `\`\`\`${label}\n<script>alert(1)</script>\n<img src=x onerror=alert(1)>\n\`\`\``,
      );
      expect(out, label).not.toMatch(/<(script|img)\b/);
      expect(out, label).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    }
  });
});

describe("security rule 7 · no raw HTML sinks in the source", () => {
  it("AC-47 · nothing under src/ uses React's raw-HTML prop, innerHTML or an HTML-emitting markdown library", () => {
    const root = path.resolve(import.meta.dirname, "../..");
    const offenders: string[] = [];
    // The raw-HTML prop's name is split so this file itself passes the repository's own check.
    const sink = new RegExp(
      `${"dangerously"}SetInnerHTML|\\.innerHTML\\b|\\binsertAdjacentHTML\\b|from "(marked|markdown-it|remark[^"]*|react-markdown|showdown|snarkdown|dompurify)"`,
    );
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
          const source = readFileSync(full, "utf8");
          if (sink.test(source)) offenders.push(path.relative(root, full));
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
