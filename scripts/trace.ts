/**
 * pnpm trace: list every AC in docs/prd.md with the tests that name it, and fail if an AC in
 * docs/plans/done-acs.json has none (docs/trd.md §5.2). Add a slice's ACs to done-acs.json in
 * the pull request that lands their tests.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  DONE_ACS,
  PRD,
  TEST_FILE,
  TEST_ROOTS,
  type SourceFile,
  formatReport,
  trace,
} from "./lib/trace";

const root = path.resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

function testFiles(): SourceFile[] {
  const files: SourceFile[] = [];
  for (const dir of TEST_ROOTS) {
    if (!existsSync(path.join(root, dir))) continue;
    for (const entry of readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" })) {
      const file = path.posix.join(dir, entry.split(path.sep).join("/"));
      if (file.includes("node_modules/") || !TEST_FILE.test(file)) continue;
      files.push({ path: file, source: read(file) });
    }
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

function main(): number {
  let doneAcs: unknown;
  try {
    doneAcs = JSON.parse(read(DONE_ACS));
  } catch (error) {
    console.error(`trace: can't read ${DONE_ACS}: ${(error as Error).message}`);
    return 1;
  }

  const result = trace(read(PRD), doneAcs, testFiles());
  console.log(formatReport(result));
  if (result.errors.length > 0) {
    console.error(`\ntrace: ${result.errors.length} problem(s):`);
    for (const error of result.errors) console.error(`  ${error}`);
    return 1;
  }
  return 0;
}

process.exitCode = main();
