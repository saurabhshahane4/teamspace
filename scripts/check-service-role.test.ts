import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const script = path.resolve(import.meta.dirname, "check-service-role.sh");
// Built at run time so that this file doesn't contain the name it checks for.
const KEY = ["SUPABASE", "SERVICE", "ROLE", "KEY"].join("_");

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repo(files: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), "check-service-role-"));
  dirs.push(dir);
  execFileSync("git", ["init", "--quiet"], { cwd: dir });
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

const check = (dir: string) => spawnSync("bash", [script, dir], { encoding: "utf8" });

describe("check:service-role", () => {
  it("passes when only src/lib/supabase/service.ts reads the key", () => {
    const result = check(
      repo({
        "src/lib/supabase/service.ts": `const key = process.env.${KEY};`,
        "src/app/page.tsx": "export default function Page() { return null; }",
      }),
    );
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("fails and names the file and line when any other source file mentions the key", () => {
    const result = check(
      repo({
        "src/lib/supabase/service.ts": `const key = process.env.${KEY};`,
        "src/components/Leak.tsx": `"use client";\nconst key = process.env.${KEY};`,
      }),
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`src/components/Leak.tsx:2:const key = process.env.${KEY};`);
  });

  it("skips ignored files and files that aren't code", () => {
    const result = check(
      repo({
        ".gitignore": "node_modules/\n",
        "node_modules/some-lib/index.js": `process.env.${KEY}`,
        "infra/README.md": `| ${KEY} | server only |`,
      }),
    );
    expect(result.status).toBe(0);
  });
});
