import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ERRORS } from "./errors";

// docs/api.md §2: "Adding a code means updating this table." Keeps the two in step.
function documentedCodes(): Map<string, number> {
  const doc = readFileSync(path.resolve(import.meta.dirname, "../../../docs/api.md"), "utf8");
  const section = doc.slice(doc.indexOf("## 2. Error contract"), doc.indexOf("## 3. Endpoints"));
  const codes = new Map<string, number>();
  for (const match of section.matchAll(/^\|\s*(\d{3})\s*\|\s*`([a-z_]+)`\s*\|/gm))
    codes.set(match[2], Number(match[1]));
  return codes;
}

describe("error codes (docs/api.md §2)", () => {
  it("has exactly the codes in the api.md table, with the same HTTP status", () => {
    const documented = documentedCodes();
    expect(documented.size).toBeGreaterThan(0);
    const inCode = new Map(Object.entries(ERRORS).map(([code, e]) => [code, e.status]));
    expect(inCode).toEqual(documented);
  });

  it("gives every code a default message", () => {
    for (const error of Object.values(ERRORS)) expect(error.message.length).toBeGreaterThan(0);
  });

  it("AC-03 · has workspace_not_found (404) for a workspace the caller isn't in (Q-S4-4)", () => {
    expect(ERRORS).toHaveProperty("workspace_not_found.status", 404);
  });
});
