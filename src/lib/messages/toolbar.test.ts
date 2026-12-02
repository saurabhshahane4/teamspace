import { describe, expect, it } from "vitest";
import { parseMessage } from "./format";
import { applyFormat, formatShortcut, type Edit } from "./toolbar";

// AC-91 · toolbar transforms write the AC-47 markup the renderer reads back.

/** "a [b] c": brackets mark the selection in these tests. */
function sel(marked: string): Edit {
  const start = marked.indexOf("[");
  const end = marked.indexOf("]") - 1;
  return { value: marked.replace("[", "").replace("]", ""), start, end };
}
function show({ value, start, end }: Edit): string {
  return value.slice(0, start) + "[" + value.slice(start, end) + "]" + value.slice(end);
}

describe("AC-91 · inline formats", () => {
  it("AC-91 c1 · bold wraps the selection in asterisks and keeps it selected", () => {
    expect(show(applyFormat(sel("say [hello] now"), "bold"))).toBe("say *[hello]* now");
  });
  it("AC-91 c1 · italic, strikethrough and code use _ ~ and `", () => {
    expect(show(applyFormat(sel("[x]"), "italic"))).toBe("_[x]_");
    expect(show(applyFormat(sel("[x]"), "strike"))).toBe("~[x]~");
    expect(show(applyFormat(sel("[x]"), "code"))).toBe("`[x]`");
  });
  it("AC-91 c1 · pressing it again takes the markup off (outside or inside the selection)", () => {
    expect(show(applyFormat(sel("say *[hello]* now"), "bold"))).toBe("say [hello] now");
    expect(show(applyFormat(sel("say [*hello*] now"), "bold"))).toBe("say [hello] now");
  });
  it("AC-91 c1 · spaces at the edges stay outside, so the parser still sees bold", () => {
    const edit = applyFormat(sel("say[ hello ]now"), "bold");
    expect(edit.value).toBe("say *hello* now");
    expect(parseMessage(edit.value)).toEqual([
      {
        type: "paragraph",
        children: [
          { type: "text", text: "say " },
          { type: "bold", children: [{ type: "text", text: "hello" }] },
          { type: "text", text: " now" },
        ],
      },
    ]);
  });
  it("AC-91 c1 · with nothing selected inserts a pair with the caret between, and a second press removes it", () => {
    const once = applyFormat({ value: "ab", start: 1, end: 1 }, "bold");
    expect(once).toEqual({ value: "a**b", start: 2, end: 2 });
    expect(applyFormat(once, "bold")).toEqual({ value: "ab", start: 1, end: 1 });
  });
});

describe("AC-91 · block formats", () => {
  it("AC-91 c2 · bulleted list prefixes every selected line and renders as a list", () => {
    const edit = applyFormat(sel("[one\ntwo]"), "bullets");
    expect(edit.value).toBe("- one\n- two");
    expect(parseMessage(edit.value)[0]).toMatchObject({ type: "list", ordered: false });
  });
  it("AC-91 c2 · numbered list counts the lines and renders as an ordered list", () => {
    const edit = applyFormat(sel("[one\ntwo\nthree]"), "numbers");
    expect(edit.value).toBe("1. one\n2. two\n3. three");
    expect(parseMessage(edit.value)[0]).toMatchObject({ type: "list", ordered: true, start: 1 });
  });
  it("AC-91 c2 · a list button swaps another list's markers instead of stacking them", () => {
    expect(applyFormat(sel("[- one\n- two]"), "numbers").value).toBe("1. one\n2. two");
  });
  it("AC-91 c2 · the same list button again takes the markers off", () => {
    expect(applyFormat(sel("[- one\n- two]"), "bullets").value).toBe("one\ntwo");
  });
  it("AC-91 c2 · a caret alone formats its whole line", () => {
    const edit = applyFormat({ value: "first\nsecond", start: 8, end: 8 }, "quote");
    expect(edit.value).toBe("first\n> second");
    expect(parseMessage(edit.value)[1]).toMatchObject({ type: "quote" });
  });
  it("AC-91 c2 · a code block puts the lines between fences and keeps the code selected", () => {
    const edit = applyFormat(sel("look:\n[let a = 1;]"), "codeblock");
    expect(edit.value).toBe("look:\n```\nlet a = 1;\n```");
    expect(show(edit)).toBe("look:\n```\n[let a = 1;]\n```");
    expect(parseMessage(edit.value)[1]).toEqual({ type: "code", text: "let a = 1;" });
    expect(applyFormat(edit, "codeblock").value).toBe("look:\nlet a = 1;");
  });
});

describe("AC-91 · shortcuts", () => {
  const key = (
    k: string,
    mods: Partial<Record<"ctrlKey" | "metaKey" | "shiftKey" | "altKey", boolean>>,
  ) => ({
    key: k,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  });
  it("AC-91 c3 · Ctrl/⌘+B, Ctrl/⌘+I and Ctrl/⌘+Shift+X", () => {
    expect(formatShortcut(key("b", { ctrlKey: true }))).toBe("bold");
    expect(formatShortcut(key("b", { metaKey: true }))).toBe("bold");
    expect(formatShortcut(key("i", { ctrlKey: true }))).toBe("italic");
    expect(formatShortcut(key("X", { metaKey: true, shiftKey: true }))).toBe("strike");
  });
  it("AC-91 c3 · plain letters and other combinations are left alone", () => {
    expect(formatShortcut(key("b", {}))).toBeNull();
    expect(formatShortcut(key("x", { ctrlKey: true }))).toBeNull();
    expect(formatShortcut(key("b", { ctrlKey: true, altKey: true }))).toBeNull();
  });
});
