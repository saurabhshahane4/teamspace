import path from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Built at run time so that this file doesn't contain the banned prop name itself.
const RAW_HTML = ["dangerously", "Set", "Inner", "HTML"].join("");

const eslint = new ESLint({ cwd: path.resolve(import.meta.dirname, "..") });

async function lint(code: string) {
  const [result] = await eslint.lintText(code, { filePath: "src/components/Example.tsx" });
  return result.messages.map((m) => ({ rule: m.ruleId, severity: m.severity }));
}

const error = (rule: string) => ({ rule, severity: 2 });

describe("eslint config", { timeout: 30_000 }, () => {
  it("rejects the raw-HTML prop on an element (security rule 7, SEC-06)", async () => {
    expect(
      await lint(`export const A = () => <div ${RAW_HTML}={{ __html: "<b>x</b>" }} />;\n`),
    ).toContainEqual(error("no-restricted-syntax"));
  });

  it("rejects the raw-HTML prop on a component", async () => {
    const code = `const Box = (p: object) => p;\nexport const A = () => <Box ${RAW_HTML}={{ __html: "x" }} />;\n`;
    expect(await lint(code)).toContainEqual(error("no-restricted-syntax"));
  });

  it("rejects the raw-HTML key in createElement props", async () => {
    const code = `import { createElement } from "react";\nexport const a = createElement("div", { ${RAW_HTML}: { __html: "x" } });\n`;
    expect(await lint(code)).toContainEqual(error("no-restricted-syntax"));
  });

  it("turns on the full jsx-a11y recommended set as errors (ADR-0012)", async () => {
    const messages = await lint(`export const A = () => <div onClick={() => {}}>Open</div>;\n`);
    expect(messages).toContainEqual(error("jsx-a11y/click-events-have-key-events"));
    expect(messages).toContainEqual(error("jsx-a11y/no-static-element-interactions"));
  });

  it("accepts message text rendered as a React text node", async () => {
    expect(await lint(`export const A = ({ body }: { body: string }) => <p>{body}</p>;\n`)).toEqual(
      [],
    );
  });
});
