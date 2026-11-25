/**
 * AC traceability (docs/trd.md §5.2).
 *
 * Lists every AC in docs/prd.md and the tests whose names mention it, and fails when an AC
 * listed in docs/plans/done-acs.json (the ACs of finished slices) has no test.
 *
 * A test "mentions" an AC when the id appears in its name:
 * - Vitest and Playwright: the title of it(), test() or describe(), e.g.
 *   `test("AC-14 c2 · returns 403 not_a_member for a direct API call", ...)`.
 *   Skipped, todo and fixme tests don't count.
 * - pgTAP: a string literal in a *.test.sql file, usually the assertion description.
 */

export const PRD = "docs/prd.md";
export const DONE_ACS = "docs/plans/done-acs.json";
/** Where tests live. Tooling tests in scripts/ are not AC tests and are not scanned. */
export const TEST_ROOTS = ["src", "tests", "e2e", "supabase/tests"];
export const TEST_FILE = /\.(test|spec)\.tsx?$|\.test\.sql$/;

const AC_ID = /\bAC-\d{2,}\b/g;

export interface TestRef {
  file: string;
  name: string;
}

export interface SourceFile {
  path: string;
  source: string;
}

export interface TraceResult {
  /** Every AC id defined in the PRD, in numeric order. */
  acs: string[];
  done: string[];
  tests: Map<string, TestRef[]>;
  errors: string[];
}

const byNumber = (a: string, b: string) => Number(a.slice(3)) - Number(b.slice(3));

/** AC ids defined in the PRD: the first cell of an acceptance-criteria row, `| AC-01 |` or `| **AC-14** |`. */
export function prdAcIds(markdown: string): string[] {
  const ids = new Set<string>();
  for (const match of markdown.matchAll(/^\|\s*\**(AC-\d{2,})\**\s*\|/gm)) ids.add(match[1]);
  return [...ids].sort(byNumber);
}

// it("…"), test.only('…'), describe.serial(`…`): group 1 = modifiers, group 3 = title.
const TEST_CALL =
  /\b(?:it|test|describe)((?:\.[a-zA-Z]+)*)\s*\(\s*(["'`])((?:\\.|(?!\2)[^\\])*?)\2/g;
const NOT_RUN = /\.(skip|todo|fixme)\b/;
const SQL_STRING = /'((?:[^']|'')*)'/g;

/** Test names in a file that mention at least one AC id. */
export function testNames(file: SourceFile): string[] {
  const names: string[] = [];
  if (file.path.endsWith(".sql")) {
    for (const match of file.source.matchAll(SQL_STRING))
      names.push(match[1].replaceAll("''", "'"));
  } else {
    for (const match of file.source.matchAll(TEST_CALL)) {
      if (!NOT_RUN.test(match[1])) names.push(match[3]);
    }
  }
  return names.filter((name) => name.match(AC_ID));
}

export function trace(prd: string, doneAcs: unknown, files: SourceFile[]): TraceResult {
  const acs = prdAcIds(prd);
  const known = new Set(acs);
  const errors: string[] = [];
  const tests = new Map<string, TestRef[]>(acs.map((ac) => [ac, []]));

  for (const file of files) {
    for (const name of testNames(file)) {
      for (const ac of new Set(name.match(AC_ID))) {
        const refs = tests.get(ac);
        if (refs) refs.push({ file: file.path, name });
        else errors.push(`${file.path}: test "${name}" names ${ac}, which is not in ${PRD}.`);
      }
    }
  }

  let done: string[] = [];
  if (!Array.isArray(doneAcs) || !doneAcs.every((id) => typeof id === "string")) {
    errors.push(`${DONE_ACS} must be a JSON list of AC ids, e.g. ["AC-01", "AC-13"].`);
  } else {
    done = [...new Set(doneAcs)].sort(byNumber);
    for (const ac of done) {
      if (!known.has(ac)) errors.push(`${DONE_ACS} lists ${ac}, which is not in ${PRD}.`);
      else if (tests.get(ac)!.length === 0) {
        errors.push(`${ac} is in a finished slice (${DONE_ACS}) but no test name mentions it.`);
      }
    }
  }

  return { acs, done, tests, errors };
}

/** One line per AC: id, done marker, and the tests that mention it. */
export function formatReport(result: TraceResult): string {
  const done = new Set(result.done);
  const lines = [
    `AC traceability: ${result.acs.length} ACs in ${PRD}, ${done.size} in finished slices.`,
    "",
  ];
  for (const ac of result.acs) {
    const refs = result.tests.get(ac) ?? [];
    const status = done.has(ac) ? "done" : "    ";
    lines.push(`${ac}  ${status}  ${refs.length === 0 ? "-" : `${refs.length} test(s)`}`);
    for (const ref of refs) lines.push(`        ${ref.file} › ${ref.name}`);
  }
  return lines.join("\n");
}
