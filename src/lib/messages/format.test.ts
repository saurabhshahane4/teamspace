import { describe, expect, it } from "vitest";
import { type Block, type Inline, parseMessage } from "./format";

// AC-47 · the formatting subset is parsed into a tree of text, never HTML (security rule 7,
// docs/plans/slice-8.md Q-S8-15). The tree has no node that carries markup: the UI renders each
// node as a React element or a text node.

const ID = "a0000000-0000-4000-8000-000000000002";
const text = (value: string): Inline => ({ type: "text", text: value });
const para = (...children: Inline[]): Block => ({ type: "paragraph", children });
/** The inline children of a one-paragraph body. */
const inline = (body: string): Inline[] => {
  const [block, ...rest] = parseMessage(body);
  expect(rest).toEqual([]);
  expect(block?.type).toBe("paragraph");
  return (block as Extract<Block, { type: "paragraph" }>).children;
};

describe("AC-47 · inline markers", () => {
  it("AC-47 · *bold*, _italic_, ~strike~ and `code` become nodes", () => {
    expect(inline("*bold*")).toEqual([{ type: "bold", children: [text("bold")] }]);
    expect(inline("_italic_")).toEqual([{ type: "italic", children: [text("italic")] }]);
    expect(inline("~gone~")).toEqual([{ type: "strike", children: [text("gone")] }]);
    expect(inline("`x + 1`")).toEqual([{ type: "code", text: "x + 1" }]);
  });

  it("AC-47 · markers work inside a sentence and keep the text around them", () => {
    expect(inline("this is *very* good, _really_.")).toEqual([
      text("this is "),
      { type: "bold", children: [text("very")] },
      text(" good, "),
      { type: "italic", children: [text("really")] },
      text("."),
    ]);
  });

  it("AC-47 · bold, italic and strike nest; code takes its content literally", () => {
    expect(inline("*bold _and italic_*")).toEqual([
      {
        type: "bold",
        children: [text("bold "), { type: "italic", children: [text("and italic")] }],
      },
    ]);
    expect(inline("`*not bold* <b>`")).toEqual([{ type: "code", text: "*not bold* <b>" }]);
  });

  it("AC-47 · an unterminated marker stays as typed", () => {
    expect(inline("*bold")).toEqual([text("*bold")]);
    expect(inline("a_b")).toEqual([text("a_b")]);
    expect(inline("~half")).toEqual([text("~half")]);
    expect(inline("`open")).toEqual([text("`open")]);
    expect(inline("*one _two*")).toEqual([{ type: "bold", children: [text("one _two")] }]);
  });

  it("AC-47 · empty pairs and markers around spaces stay as typed", () => {
    expect(inline("**")).toEqual([text("**")]);
    expect(inline("``")).toEqual([text("``")]);
    expect(inline("* not bold *")).toEqual([text("* not bold *")]);
    expect(inline("2 * 3 * 4")).toEqual([text("2 * 3 * 4")]);
  });

  it("AC-47 · markers inside words stay as typed (snake_case_name, 2*3*4)", () => {
    expect(inline("use snake_case_name here")).toEqual([text("use snake_case_name here")]);
    expect(inline("2*3*4")).toEqual([text("2*3*4")]);
  });

  it("AC-47 · a doubled marker is typed text (__init__, **x**, window.__x)", () => {
    expect(inline("__init__")).toEqual([text("__init__")]);
    expect(inline("**x**")).toEqual([text("**x**")]);
    expect(inline("a.__b and c.__d")).toEqual([text("a.__b and c.__d")]);
  });

  it("AC-47 · the first closing marker wins", () => {
    expect(inline("*a* and *b*")).toEqual([
      { type: "bold", children: [text("a")] },
      text(" and "),
      { type: "bold", children: [text("b")] },
    ]);
  });

  it("AC-47 · deeply nested markers stop nesting instead of recursing without end", () => {
    const body = "*_~*_~*_~*x*~_*~_*~_*";
    expect(() => parseMessage(body)).not.toThrow();
    expect(JSON.stringify(parseMessage(body)).length).toBeLessThan(10_000);
  });

  it("AC-47 · a mention token inside formatting stays a mention", () => {
    expect(inline(`*hi <@${ID}>*`)).toEqual([
      { type: "bold", children: [text("hi "), { type: "mention", userId: ID }] },
    ]);
    expect(inline(`<@${ID}> said _hi_`)).toEqual([
      { type: "mention", userId: ID },
      text(" said "),
      { type: "italic", children: [text("hi")] },
    ]);
  });

  it("AC-47 · a mention token inside inline code stays text", () => {
    expect(inline(`\`<@${ID}>\``)).toEqual([{ type: "code", text: `<@${ID}>` }]);
  });
});

describe("AC-47 · links", () => {
  it("AC-47 · http and https addresses become links", () => {
    expect(inline("see https://example.com/a?b=1#c now")).toEqual([
      text("see "),
      { type: "link", href: "https://example.com/a?b=1#c", text: "https://example.com/a?b=1#c" },
      text(" now"),
    ]);
    expect(inline("http://example.com")).toEqual([
      { type: "link", href: "http://example.com/", text: "http://example.com" },
    ]);
  });

  it("AC-47 · trailing punctuation is left out of the link", () => {
    expect(inline("go to https://example.com/x, then (https://example.com/y).")).toEqual([
      text("go to "),
      { type: "link", href: "https://example.com/x", text: "https://example.com/x" },
      text(", then ("),
      { type: "link", href: "https://example.com/y", text: "https://example.com/y" },
      text(")."),
    ]);
  });

  it("AC-47 · a balanced bracket stays in the link", () => {
    expect(inline("https://en.wikipedia.org/wiki/Foo_(bar)")).toEqual([
      {
        type: "link",
        href: "https://en.wikipedia.org/wiki/Foo_(bar)",
        text: "https://en.wikipedia.org/wiki/Foo_(bar)",
      },
    ]);
  });

  it("AC-47 · javascript:, data:, file: and other schemes are not linked", () => {
    for (const body of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "file:///etc/passwd",
      "ftp://example.com",
      "vbscript:msgbox(1)",
      "//example.com",
      "www.example.com",
    ])
      expect(inline(body)).toEqual([text(body)]);
  });

  it("AC-47 · a scheme smuggled after http is not linked as another", () => {
    expect(inline("https://")).toEqual([text("https://")]);
    const links = JSON.stringify(inline("http://a.test/javascript:alert(1)"));
    expect(links).not.toContain('"href":"javascript');
  });

  it("AC-47 · a link inside bold keeps the closing marker out of the address", () => {
    expect(inline("*https://example.com*")).toEqual([
      {
        type: "bold",
        children: [{ type: "link", href: "https://example.com/", text: "https://example.com" }],
      },
    ]);
  });

  it("AC-47 · addresses inside inline code stay text", () => {
    expect(inline("`https://example.com`")).toEqual([
      { type: "code", text: "https://example.com" },
    ]);
  });

  it("AC-47 · a link's visible text is the address typed, so it can't disguise another", () => {
    const [link] = inline("https://example.com/%41") as Extract<Inline, { type: "link" }>[];
    expect(link.text).toBe("https://example.com/%41");
  });
});

describe("AC-47 · blocks", () => {
  it("AC-47 · plain lines stay one paragraph with their line breaks", () => {
    expect(parseMessage("one\ntwo")).toEqual([para(text("one\ntwo"))]);
    expect(parseMessage("hello")).toEqual([para(text("hello"))]);
    expect(parseMessage("")).toEqual([]);
  });

  it("AC-47 · a fenced block keeps its lines literally", () => {
    expect(parseMessage("before\n```\nconst a = *1*;\n<b>x</b>\n```\nafter")).toEqual([
      para(text("before")),
      { type: "code", text: "const a = *1*;\n<b>x</b>" },
      para(text("after")),
    ]);
  });

  it("AC-47 AC-102 c8 · a fence may carry a language label, kept for highlighting", () => {
    expect(parseMessage("```ts\nlet x = 1;\n```")).toEqual([
      { type: "code", text: "let x = 1;", lang: "ts" },
    ]);
    expect(parseMessage("```\nlet x = 1;\n```")[0]).not.toHaveProperty("lang");
    // A label is letters, digits, `_`, `+` and `-` only; anything else isn't a fence.
    expect(parseMessage('```ts" onload="x\nlet x = 1;\n```')[0].type).toBe("paragraph");
  });

  it("AC-47 · an unclosed fence stays as typed", () => {
    expect(parseMessage("```\nno end *here*")).toEqual([
      para(text("```\nno end "), { type: "bold", children: [text("here")] }),
    ]);
  });

  it("AC-47 · quotes group consecutive > lines", () => {
    expect(parseMessage("> a *b*\n> c\nafter")).toEqual([
      {
        type: "quote",
        children: [text("a "), { type: "bold", children: [text("b")] }, text("\nc")],
      },
      para(text("after")),
    ]);
    expect(parseMessage(">tight")).toEqual([{ type: "quote", children: [text("tight")] }]);
  });

  it("AC-47 · - and 1. lists group consecutive lines", () => {
    expect(parseMessage("- one\n- *two*\n- three")).toEqual([
      {
        type: "list",
        ordered: false,
        start: 1,
        items: [[text("one")], [{ type: "bold", children: [text("two")] }], [text("three")]],
      },
    ]);
    expect(parseMessage("3. c\n4. d")).toEqual([
      { type: "list", ordered: true, start: 3, items: [[text("c")], [text("d")]] },
    ]);
  });

  it("AC-47 · a dash without a space, or a number without a dot, isn't a list", () => {
    expect(parseMessage("-not a list")).toEqual([para(text("-not a list"))]);
    expect(parseMessage("1) nope")).toEqual([para(text("1) nope"))]);
    expect(parseMessage("-")).toEqual([para(text("-"))]);
  });

  it("AC-47 · an empty line ends a list or quote and separates paragraphs", () => {
    expect(parseMessage("- a\n\nb")).toEqual([
      { type: "list", ordered: false, start: 1, items: [[text("a")]] },
      para(text("b")),
    ]);
  });
});

describe("AC-47 · anything else shows as typed (security rule 7)", () => {
  const payloads = [
    "<script>alert(1)</script>",
    '<img src=x onerror="alert(1)">',
    "<b>bold</b>",
    '<a href="javascript:alert(1)">x</a>',
    "<iframe src=//evil></iframe>",
    "&lt;b&gt; &amp; &#x3C;",
    "[click](javascript:alert(1))",
    "<@not-an-id>",
    "<@a0000000-0000-4000-8000-00000000000>",
  ];

  it("AC-47 · HTML and script text stays one text node, character for character", () => {
    for (const payload of payloads) expect(inline(payload)).toEqual([text(payload)]);
  });

  it("AC-47 · markdown link and image syntax isn't interpreted; only the address inside is linked", () => {
    expect(inline("[click](https://evil.test/x)")).toEqual([
      text("[click]("),
      { type: "link", href: "https://evil.test/x", text: "https://evil.test/x" },
      text(")"),
    ]);
    expect(inline("![x](javascript:alert(1))")).toEqual([text("![x](javascript:alert(1))")]);
  });

  it("AC-47 · HTML inside the supported markers stays text inside them", () => {
    expect(inline("*<script>alert(1)</script>*")).toEqual([
      { type: "bold", children: [text("<script>alert(1)</script>")] },
    ]);
    expect(parseMessage("> <img src=x onerror=alert(1)>")).toEqual([
      { type: "quote", children: [text("<img src=x onerror=alert(1)>")] },
    ]);
    expect(parseMessage("- <b>x</b>")).toEqual([
      { type: "list", ordered: false, start: 1, items: [[text("<b>x</b>")]] },
    ]);
  });

  it("AC-47 · only the tree's own node types ever appear", () => {
    const allowed = new Set([
      "text",
      "mention",
      "bold",
      "italic",
      "strike",
      "code",
      "link",
      "paragraph",
      "quote",
      "list",
    ]);
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (node && typeof node === "object") {
        const { type } = node as { type?: string };
        if (type) expect(allowed.has(type), String(type)).toBe(true);
        Object.values(node).forEach(walk);
      }
    };
    walk(parseMessage(payloads.join("\n")));
    walk(
      parseMessage(
        `*${payloads.join("* _")}_\n> ${payloads[0]}\n- ${payloads[1]}\n\`\`\`\n${payloads[2]}\n\`\`\``,
      ),
    );
  });

  it("AC-47 · link hrefs are always http or https", () => {
    const body = `${payloads.join(" ")} https://ok.test javascript:x http://ok.test/a`;
    const hrefs: string[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (node && typeof node === "object") {
        const n = node as { type?: string; href?: string };
        if (n.type === "link" && n.href) hrefs.push(n.href);
        Object.values(node).forEach(walk);
      }
    };
    walk(parseMessage(body));
    expect(hrefs).toEqual(["https://ok.test/", "http://ok.test/a"]);
  });

  it("AC-47 · a 4,000-character worst case parses in well under a second", () => {
    const bodies = [
      "*".repeat(4000),
      "_a ".repeat(1300),
      "*a_".repeat(1300),
      "`".repeat(4000),
      "https://".repeat(500),
      "- ".repeat(2000),
      "> ".repeat(2000),
      "~*_`".repeat(1000),
    ];
    const started = performance.now();
    for (const body of bodies) parseMessage(body);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
